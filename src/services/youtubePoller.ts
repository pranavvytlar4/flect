import { decryptToken, encryptToken } from '../crypto';
import type { AutomationStore } from '../db';
import type { YouTubeChannelRecord } from '../types';
import { matchSimpleRule } from './ruleEngine';
import type { YouTubeApiClient } from './youtubeApi';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export interface YouTubePollResult {
  channelId: string;
  checked: number;
  replied: number;
  skippedOwn: number;
  skippedDuplicate: number;
  skippedOld: number;
  skippedNoMatch: number;
  errors: number;
}

export async function getValidYouTubeToken(options: {
  channel: YouTubeChannelRecord;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  encryptionKey: Buffer | null;
  now: number;
}): Promise<string> {
  const { channel, store, ytApi, encryptionKey, now } = options;
  const current = decryptToken(channel.accessTokenEnc, encryptionKey);
  if (channel.tokenExpiresAt - now > 5 * 60 * 1000) {
    return current;
  }
  if (!channel.refreshTokenEnc) {
    throw new Error(`YouTube access token for ${channel.title} expired. Please reconnect.`);
  }
  const refreshToken = decryptToken(channel.refreshTokenEnc, encryptionKey);
  const refreshed = await ytApi.refreshAccessToken(refreshToken);
  const nextExpiresAt = now + refreshed.expiresInSeconds * 1000;
  await store.updateYouTubeChannelToken(
    channel.id,
    encryptToken(refreshed.accessToken, encryptionKey),
    nextExpiresAt
  );
  return refreshed.accessToken;
}

export async function pollYouTubeChannel(options: {
  channel: YouTubeChannelRecord;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  encryptionKey: Buffer | null;
  now?: () => number;
}): Promise<YouTubePollResult> {
  const { channel, store, ytApi, encryptionKey } = options;
  const now = (options.now ?? (() => Date.now()))();

  const summary: YouTubePollResult = {
    channelId: channel.id,
    checked: 0,
    replied: 0,
    skippedOwn: 0,
    skippedDuplicate: 0,
    skippedOld: 0,
    skippedNoMatch: 0,
    errors: 0,
  };

  if (!channel.isActive) {
    return summary;
  }

  const accessToken = await getValidYouTubeToken({ channel, store, ytApi, encryptionKey, now });
  const comments = await ytApi.listRecentComments(accessToken, channel.channelId, 25);
  const rules = await store.listYouTubeRules(channel.id);

  for (const comment of comments) {
    summary.checked += 1;

    if (comment.authorChannelId && comment.authorChannelId === channel.channelId) {
      summary.skippedOwn += 1;
      continue;
    }

    const eventKey = `yt:${channel.id}:${comment.commentId}`;
    if (!(await store.markEventProcessedIfNew(eventKey, channel.id))) {
      summary.skippedDuplicate += 1;
      continue;
    }

    if (now - comment.publishedAtMs > TWENTY_FOUR_HOURS_MS) {
      summary.skippedOld += 1;
      continue;
    }

    const match = matchSimpleRule(comment.text, rules, comment.authorName, {
      targetVideoId: comment.videoId,
    });
    if (!match) {
      summary.skippedNoMatch += 1;
      await store.addYouTubeLog({
        channelId: channel.id,
        commentId: comment.commentId,
        videoId: comment.videoId,
        authorName: comment.authorName,
        incomingText: comment.text,
        status: 'skipped_no_match',
      });
      continue;
    }

    try {
      await ytApi.replyToComment(accessToken, comment.commentId, match.replyText);
      await store.addYouTubeLog({
        channelId: channel.id,
        commentId: comment.commentId,
        videoId: comment.videoId,
        authorName: comment.authorName,
        incomingText: comment.text,
        matchedRuleId: match.rule.id,
        matchedRuleName: match.rule.name,
        replyText: match.replyText,
        status: 'replied',
      });
      summary.replied += 1;
    } catch (err) {
      summary.errors += 1;
      await store.addYouTubeLog({
        channelId: channel.id,
        commentId: comment.commentId,
        videoId: comment.videoId,
        authorName: comment.authorName,
        incomingText: comment.text,
        matchedRuleId: match.rule.id,
        matchedRuleName: match.rule.name,
        replyText: match.replyText,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : 'Failed to reply to YouTube comment.',
      });
    }
  }

  await store.markYouTubeChannelPolled(channel.id, now);
  return summary;
}

export async function pollAllYouTubeChannels(options: {
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  encryptionKey: Buffer | null;
  now?: () => number;
}): Promise<YouTubePollResult[]> {
  const channels = await options.store.listYouTubeChannels();
  const results: YouTubePollResult[] = [];
  for (const ch of channels) {
    if (!ch.isActive) continue;
    try {
      results.push(await pollYouTubeChannel({ ...options, channel: ch }));
    } catch (err) {
      console.error(`[youtube] Poll error for ${ch.title}:`, err instanceof Error ? err.message : err);
      results.push({
        channelId: ch.id,
        checked: 0,
        replied: 0,
        skippedOwn: 0,
        skippedDuplicate: 0,
        skippedOld: 0,
        skippedNoMatch: 0,
        errors: 1,
      });
    }
  }
  return results;
}
