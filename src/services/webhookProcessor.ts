import type { AutomationStore } from '../db';
import type {
  InstagramMessagingEvent,
  InstagramWebhookPayload,
  MessageChannel,
} from '../types';
import type { InstagramApiClient } from './instagramApi';
import { matchRule } from './ruleEngine';
import { getValidAccountToken } from './tokenRefresher';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export interface WebhookProcessResult {
  receivedEvents: number;
  replied: number;
  skippedEcho: number;
  skippedDuplicate: number;
  skippedUnknownAccount: number;
  skippedInactive: number;
  skippedCooldown: number;
  skippedNoMatch: number;
  skippedWindowExpired: number;
  errors: number;
}

export function normalizeWebhookTimestampMs(ts?: number): number {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) {
    return Date.now();
  }
  // Meta sends Unix ms in most Instagram webhooks, but guard against Unix seconds.
  return ts < 1e12 ? ts * 1000 : ts;
}

function extractIncomingEvent(event: InstagramMessagingEvent): {
  text: string;
  channel: MessageChannel;
} {
  if (event.message?.is_deleted) {
    return { text: '', channel: 'ig_dm' };
  }
  const hasStoryMention = event.message?.attachments?.some(
    (att) => att.type === 'story_mention'
  );
  if (hasStoryMention) {
    return {
      text: event.message?.text?.trim() || 'story_mention',
      channel: 'ig_mention',
    };
  }
  if (event.message?.quick_reply?.payload) {
    return { text: event.message.quick_reply.payload, channel: 'ig_dm' };
  }
  if (event.message?.text) {
    return { text: event.message.text, channel: 'ig_dm' };
  }
  if (event.postback?.payload) {
    return { text: event.postback.payload, channel: 'ig_dm' };
  }
  if (event.postback?.title) {
    return { text: event.postback.title, channel: 'ig_dm' };
  }
  return { text: '', channel: 'ig_dm' };
}

export async function processInstagramWebhook(options: {
  payload: InstagramWebhookPayload;
  store: AutomationStore;
  igApi: InstagramApiClient;
  encryptionKey: Buffer | null;
  now?: () => number;
}): Promise<WebhookProcessResult> {
  const { payload, store, igApi, encryptionKey } = options;
  const getNow = options.now ?? (() => Date.now());

  const summary: WebhookProcessResult = {
    receivedEvents: 0,
    replied: 0,
    skippedEcho: 0,
    skippedDuplicate: 0,
    skippedUnknownAccount: 0,
    skippedInactive: 0,
    skippedCooldown: 0,
    skippedNoMatch: 0,
    skippedWindowExpired: 0,
    errors: 0,
  };

  if (payload.object !== 'instagram' || !Array.isArray(payload.entry)) {
    return summary;
  }

  for (const entry of payload.entry) {
    const entryId = entry.id ? String(entry.id) : '';
    if (!entryId) continue;

    const account = await store.getAccountByIgId(entryId);
    if (!account) {
      summary.skippedUnknownAccount +=
        (Array.isArray(entry.messaging) ? entry.messaging.length : 0) +
        (Array.isArray(entry.changes) ? entry.changes.length : 0);
      continue;
    }

    // 1. Direct Messages & Story Mention attachments (entry.messaging)
    if (Array.isArray(entry.messaging)) {
      for (const event of entry.messaging) {
        summary.receivedEvents += 1;

        const senderId = event.sender?.id ? String(event.sender.id) : '';
        const isEcho =
          event.message?.is_echo === true ||
          senderId === entryId ||
          senderId === account.igUserId ||
          (account.appScopedId !== null && senderId === account.appScopedId);

        if (!senderId || isEcho) {
          summary.skippedEcho += 1;
          continue;
        }

        const { text: incomingText, channel } = extractIncomingEvent(event);
        if (!incomingText.trim()) {
          continue;
        }

        const incomingMid = event.message?.mid || event.postback?.mid || null;
        const eventKey = incomingMid
          ? `mid:${account.id}:${incomingMid}`
          : `evt:${account.id}:${channel}:${senderId}:${event.timestamp ?? ''}:${incomingText}`;

        if (!(await store.markEventProcessedIfNew(eventKey, account.id))) {
          summary.skippedDuplicate += 1;
          continue;
        }

        if (!account.isActive) {
          summary.skippedInactive += 1;
          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: senderId,
            incomingMid,
            incomingText,
            status: 'skipped_inactive',
          });
          continue;
        }

        const now = getNow();
        const msgTimestampMs = normalizeWebhookTimestampMs(event.timestamp);
        await store.recordUserMessage(account.id, senderId, msgTimestampMs);

        if (now - msgTimestampMs > TWENTY_FOUR_HOURS_MS) {
          summary.skippedWindowExpired += 1;
          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: senderId,
            incomingMid,
            incomingText,
            status: 'skipped_window_expired',
            errorMessage: 'Message timestamp is outside Meta 24-hour reply window.',
          });
          continue;
        }

        const senderState = await store.getSenderState(account.id, senderId);
        if (
          account.cooldownSeconds > 0 &&
          senderState?.lastAutoReplyAt !== null &&
          senderState?.lastAutoReplyAt !== undefined &&
          now - senderState.lastAutoReplyAt < account.cooldownSeconds * 1000
        ) {
          summary.skippedCooldown += 1;
          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: senderId,
            incomingMid,
            incomingText,
            status: 'skipped_cooldown',
          });
          continue;
        }

        const rules = await store.listRules(account.id);
        const match = matchRule(incomingText, rules, account, {
          channel: channel === 'ig_mention' ? 'mention' : 'dm',
        });
        if (!match) {
          summary.skippedNoMatch += 1;
          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: senderId,
            incomingMid,
            incomingText,
            status: 'skipped_no_match',
          });
          continue;
        }

        try {
          const { accessToken } = await getValidAccountToken({
            account,
            store,
            igApi,
            encryptionKey,
            now,
          });

          await igApi.sendMessage({
            igUserId: account.igUserId,
            recipientIgsid: senderId,
            text: match.replyText,
            quickReplies: match.quickReplies,
            accessToken,
            authMode: account.authMode,
          });

          await store.recordAutoReply(account.id, senderId, now, match.rule?.id ?? null);
          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: senderId,
            incomingMid,
            incomingText,
            matchedRuleId: match.rule?.id ?? null,
            matchedRuleName: match.rule?.name ?? 'Default Fallback Reply',
            replyText: match.replyText,
            status: 'replied',
          });
          summary.replied += 1;
        } catch (err) {
          summary.errors += 1;
          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: senderId,
            incomingMid,
            incomingText,
            matchedRuleId: match.rule?.id ?? null,
            matchedRuleName: match.rule?.name ?? 'Default Fallback Reply',
            replyText: match.replyText,
            status: 'error',
            errorMessage: err instanceof Error ? err.message : 'Unknown error sending DM.',
          });
        }
      }
    }

    // 2. Instagram Comments & Story/Caption Mentions (entry.changes)
    if (Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        const field = change.field;
        const val = change.value;
        if (!val || (field !== 'comments' && field !== 'mentions')) {
          continue;
        }
        summary.receivedEvents += 1;

        const fromId = val.from?.id ? String(val.from.id) : '';
        const fromUsername = val.from?.username || fromId || 'friend';
        const isOwn =
          fromId === entryId ||
          fromId === account.igUserId ||
          (account.appScopedId !== null && fromId === account.appScopedId);
        if (isOwn) {
          summary.skippedEcho += 1;
          continue;
        }

        const isComment = field === 'comments';
        const channel: MessageChannel = isComment ? 'ig_comment' : 'ig_mention';
        const commentId = val.id || val.comment_id || '';
        const targetId = commentId || val.media_id || val.media?.id || '';
        if (!targetId) continue;

        const eventKey = `${isComment ? 'cmt' : 'mnt'}:${account.id}:${targetId}`;
        if (!(await store.markEventProcessedIfNew(eventKey, account.id))) {
          summary.skippedDuplicate += 1;
          continue;
        }

        const incomingText = (val.text || (isComment ? '' : 'mention')).trim();
        if (!incomingText) continue;

        if (!account.isActive) {
          summary.skippedInactive += 1;
          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: fromUsername,
            incomingMid: targetId,
            incomingText,
            status: 'skipped_inactive',
          });
          continue;
        }

        const now = getNow();
        const mediaId = val.media?.id || val.media_id || null;
        const rules = await store.listRules(account.id);
        const match = matchRule(incomingText, rules, account, {
          channel: isComment ? 'comment' : 'mention',
          allowDefault: false,
          senderName: fromUsername,
          targetMediaId: mediaId ? String(mediaId) : null,
        });
        if (!match) {
          summary.skippedNoMatch += 1;
          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: fromUsername,
            incomingMid: targetId,
            incomingText,
            status: 'skipped_no_match',
          });
          continue;
        }

        try {
          const { accessToken } = await getValidAccountToken({
            account,
            store,
            igApi,
            encryptionKey,
            now,
          });

          if (isComment && commentId) {
            if (match.publicReplyText && match.publicReplyText.trim()) {
              await igApi.replyToComment({
                commentId,
                message: match.publicReplyText,
                accessToken,
                authMode: account.authMode,
              });
            }
            await igApi.sendPrivateReplyToComment({
              igUserId: account.igUserId,
              commentId,
              text: match.replyText,
              quickReplies: match.quickReplies,
              accessToken,
              authMode: account.authMode,
            });
          } else if (commentId) {
            await igApi.sendPrivateReplyToComment({
              igUserId: account.igUserId,
              commentId,
              text: match.replyText,
              quickReplies: match.quickReplies,
              accessToken,
              authMode: account.authMode,
            });
          } else if (fromId) {
            await igApi.sendMessage({
              igUserId: account.igUserId,
              recipientIgsid: fromId,
              text: match.replyText,
              quickReplies: match.quickReplies,
              accessToken,
              authMode: account.authMode,
            });
          }

          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: fromUsername,
            incomingMid: targetId,
            incomingText,
            matchedRuleId: match.rule?.id ?? null,
            matchedRuleName: match.rule?.name ?? null,
            replyText: match.publicReplyText
              ? `[Public] ${match.publicReplyText}\n[DM] ${match.replyText}`
              : match.replyText,
            status: 'replied',
          });
          summary.replied += 1;
        } catch (err) {
          summary.errors += 1;
          await store.addMessageLog({
            accountId: account.id,
            channel,
            senderIgsid: fromUsername,
            incomingMid: targetId,
            incomingText,
            matchedRuleId: match.rule?.id ?? null,
            matchedRuleName: match.rule?.name ?? null,
            replyText: match.replyText,
            status: 'error',
            errorMessage: err instanceof Error ? err.message : 'Failed to reply to comment/mention.',
          });
        }
      }
    }
  }

  return summary;
}
