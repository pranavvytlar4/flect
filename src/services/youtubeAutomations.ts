/**
 * Orchestration helpers for YouTube Features #2, #4, #5, and #6 (shared by poller, routes, and worker).
 * Every automation defaults to OFF, tracks daily quota, caches reads, stops cleanly on quota exhaustion,
 * and never repeats the same action on the same comment, video, or message.
 */

import type { AutomationStore } from '../db';
import type {
  YouTubeChannelRecord,
  YouTubeFirstCommentConfig,
  YouTubeGrowthConfig,
  YouTubeLiveBotConfig,
  YouTubeLiveBotSessionRecord,
  YouTubeModerationConfig,
} from '../types';
import {
  YouTubeApiError,
  type YouTubeApiClient,
  type YouTubeCommentItem,
} from './youtubeApi';
import {
  DEFAULT_LIVE_BOT_CONFIG,
  LiveChatCooldownTracker,
  matchLiveChatCommand,
  matchesLiveChatSpam,
  normalizeLiveBotConfig,
} from './youtubeLiveBot';
import {
  DEFAULT_MODERATION_CONFIG,
  buildRepeatTextCounts,
  evaluateCommentModeration,
  normalizeModerationConfig,
} from './youtubeModeration';
import {
  YouTubeQuotaExceededError,
  consumeQuotaOrThrow,
  markQuotaExhaustedForToday,
  withYouTubeCache,
} from './youtubeQuota';

export const DEFAULT_FIRST_COMMENT_CONFIG: YouTubeFirstCommentConfig = {
  templateText: '',
  enabledAt: null,
};

export const DEFAULT_GROWTH_CONFIG: YouTubeGrowthConfig = {
  thresholdPct: 50,
  minBaselineVideos: 3,
  maxVideoAgeDays: 30,
};

function handleQuotaError(err: unknown): boolean {
  return err instanceof YouTubeApiError && (err.reason === 'quotaExceeded' || err.reason === 'dailyLimitExceeded');
}

function getUtcDateKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

// ---------------- Feature #2: Comment Moderation ----------------

export interface ModerationPassResult {
  enabled: boolean;
  dryRun: boolean;
  checked: number;
  flagged: number;
  held: number;
  skippedExisting: number;
  quotaStopped: boolean;
}

export async function runModerationPass(options: {
  channel: YouTubeChannelRecord;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  accessToken: string;
  comments?: YouTubeCommentItem[];
  isBackground?: boolean;
  nowMs?: number;
}): Promise<ModerationPassResult> {
  const now = options.nowMs ?? Date.now();
  const setting = await options.store.getYouTubeFeatureSetting<YouTubeModerationConfig>(
    options.channel.id,
    'comment_moderation'
  );
  const config = normalizeModerationConfig(setting?.config ?? DEFAULT_MODERATION_CONFIG);
  const result: ModerationPassResult = {
    enabled: Boolean(setting?.enabled),
    dryRun: config.dryRun,
    checked: 0,
    flagged: 0,
    held: 0,
    skippedExisting: 0,
    quotaStopped: false,
  };
  if (!setting?.enabled) return result;

  let comments = options.comments;
  if (!comments) {
    try {
      const fetched = await withYouTubeCache({
        store: options.store,
        cacheKey: `yt:comments:${options.channel.id}`,
        channelId: options.channel.id,
        ttlMs: 3 * 60 * 1000,
        nowMs: now,
        loader: async () => {
          await consumeQuotaOrThrow({
            store: options.store,
            channelId: options.channel.id,
            endpoint: 'commentThreads.list',
            isBackground: options.isBackground,
            nowMs: now,
          });
          return options.ytApi.listRecentComments(options.accessToken, options.channel.channelId, 50);
        },
      });
      comments = fetched.data;
    } catch (err) {
      if (err instanceof YouTubeQuotaExceededError) {
        result.quotaStopped = true;
        return result;
      }
      if (handleQuotaError(err)) {
        await markQuotaExhaustedForToday({
          store: options.store,
          channelId: options.channel.id,
          endpoint: 'commentThreads.list',
          nowMs: now,
        });
        result.quotaStopped = true;
        return result;
      }
      throw err;
    }
  }

  const repeatCounts = buildRepeatTextCounts(comments);
  const toHold: Array<{ comment: YouTubeCommentItem; matchedRule: string }> = [];

  for (const comment of comments) {
    result.checked += 1;
    const existing = await options.store.getYouTubeModerationActionByComment(
      options.channel.id,
      comment.commentId
    );
    if (existing) {
      result.skippedExisting += 1;
      continue;
    }
    const match = evaluateCommentModeration({
      comment,
      ownerChannelId: options.channel.channelId,
      config,
      recentAuthorTextCounts: repeatCounts,
    });
    if (!match) continue;
    result.flagged += 1;

    if (config.dryRun) {
      await options.store.addYouTubeModerationAction({
        channelId: options.channel.id,
        commentId: comment.commentId,
        videoId: comment.videoId,
        authorChannelId: comment.authorChannelId,
        authorName: comment.authorName,
        commentText: comment.text,
        matchedRule: match.matchedRule,
        actionStatus: 'dry_run',
        isDryRun: true,
      });
      await options.store.addYouTubeLog({
        channelId: options.channel.id,
        commentId: comment.commentId,
        videoId: comment.videoId,
        authorName: comment.authorName,
        incomingText: comment.text,
        matchedRuleName: `Moderation (${match.matchedRule})`,
        replyText: '[Dry run] Would hold for review',
        status: 'dry_run',
      });
    } else {
      toHold.push({ comment, matchedRule: match.matchedRule });
    }
  }

  if (toHold.length === 0) return result;

  // Batch up to 50 comment IDs per call (saves 49x quota!)
  for (let i = 0; i < toHold.length; i += 50) {
    const batch = toHold.slice(i, i + 50);
    const ids = batch.map((b) => b.comment.commentId);
    try {
      await consumeQuotaOrThrow({
        store: options.store,
        channelId: options.channel.id,
        endpoint: 'comments.setModerationStatus',
        isBackground: options.isBackground,
        nowMs: now,
      });
      await options.ytApi.setCommentsModerationStatus(options.accessToken, ids, 'heldForReview');
      for (const item of batch) {
        await options.store.addYouTubeModerationAction({
          channelId: options.channel.id,
          commentId: item.comment.commentId,
          videoId: item.comment.videoId,
          authorChannelId: item.comment.authorChannelId,
          authorName: item.comment.authorName,
          commentText: item.comment.text,
          matchedRule: item.matchedRule,
          actionStatus: 'held_for_review',
          isDryRun: false,
        });
        await options.store.addYouTubeLog({
          channelId: options.channel.id,
          commentId: item.comment.commentId,
          videoId: item.comment.videoId,
          authorName: item.comment.authorName,
          incomingText: item.comment.text,
          matchedRuleName: `Moderation (${item.matchedRule})`,
          replyText: 'Held for review (undo available)',
          status: 'held_for_review',
        });
        result.held += 1;
      }
    } catch (err) {
      if (err instanceof YouTubeQuotaExceededError) {
        result.quotaStopped = true;
        break;
      }
      if (handleQuotaError(err)) {
        await markQuotaExhaustedForToday({
          store: options.store,
          channelId: options.channel.id,
          endpoint: 'comments.setModerationStatus',
          nowMs: now,
        });
        result.quotaStopped = true;
        break;
      }
      for (const item of batch) {
        await options.store.addYouTubeModerationAction({
          channelId: options.channel.id,
          commentId: item.comment.commentId,
          videoId: item.comment.videoId,
          authorChannelId: item.comment.authorChannelId,
          authorName: item.comment.authorName,
          commentText: item.comment.text,
          matchedRule: item.matchedRule,
          actionStatus: 'error',
          isDryRun: false,
        });
        await options.store.addYouTubeLog({
          channelId: options.channel.id,
          commentId: item.comment.commentId,
          videoId: item.comment.videoId,
          authorName: item.comment.authorName,
          incomingText: item.comment.text,
          matchedRuleName: `Moderation (${item.matchedRule})`,
          status: 'error',
          errorMessage: err instanceof Error ? err.message : 'Failed to hold comment for review.',
        });
      }
    }
  }

  return result;
}

// ---------------- Feature #4: Auto First Comment ----------------

export interface FirstCommentPassResult {
  enabled: boolean;
  checked: number;
  posted: number;
  skippedExisting: number;
  skippedNotPublic: number;
  skippedOld: number;
  quotaStopped: boolean;
}

export async function runAutoFirstCommentPass(options: {
  channel: YouTubeChannelRecord;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  accessToken: string;
  isBackground?: boolean;
  nowMs?: number;
}): Promise<FirstCommentPassResult> {
  const now = options.nowMs ?? Date.now();
  const setting = await options.store.getYouTubeFeatureSetting<YouTubeFirstCommentConfig>(
    options.channel.id,
    'auto_first_comment'
  );
  const templateText = (setting?.config?.templateText || '').trim();
  const enabledAt = setting?.config?.enabledAt ?? now;
  const result: FirstCommentPassResult = {
    enabled: Boolean(setting?.enabled && templateText),
    checked: 0,
    posted: 0,
    skippedExisting: 0,
    skippedNotPublic: 0,
    skippedOld: 0,
    quotaStopped: false,
  };
  if (!setting?.enabled || !templateText) return result;

  try {
    const uploadsIdCached = await withYouTubeCache({
      store: options.store,
      cacheKey: `yt:uploads_pl:${options.channel.id}`,
      channelId: options.channel.id,
      ttlMs: 24 * 60 * 60 * 1000,
      nowMs: now,
      loader: async () => {
        await consumeQuotaOrThrow({
          store: options.store,
          channelId: options.channel.id,
          endpoint: 'channels.list',
          isBackground: options.isBackground,
          nowMs: now,
        });
        return options.ytApi.getUploadsPlaylistId(options.accessToken, options.channel.channelId);
      },
    });
    if (!uploadsIdCached.data) return result;

    const recent = await withYouTubeCache({
      store: options.store,
      cacheKey: `yt:uploads:${options.channel.id}`,
      channelId: options.channel.id,
      ttlMs: 5 * 60 * 1000,
      nowMs: now,
      loader: async () => {
        await consumeQuotaOrThrow({
          store: options.store,
          channelId: options.channel.id,
          endpoint: 'playlistItems.list',
          isBackground: options.isBackground,
          nowMs: now,
        });
        return options.ytApi.listUploadsPlaylist(options.accessToken, uploadsIdCached.data!, 10);
      },
    });

    const candidateIds: string[] = [];
    for (const vid of recent.data) {
      result.checked += 1;
      const done = await options.store.getYouTubeFirstCommentByVideo(options.channel.id, vid.id);
      if (done) {
        result.skippedExisting += 1;
        continue;
      }
      const pubMs = vid.publishedAt ? Date.parse(vid.publishedAt) : 0;
      if (!pubMs || pubMs < enabledAt) {
        result.skippedOld += 1;
        continue;
      }
      candidateIds.push(vid.id);
    }

    if (candidateIds.length === 0) return result;

    await consumeQuotaOrThrow({
      store: options.store,
      channelId: options.channel.id,
      endpoint: 'videos.list',
      isBackground: options.isBackground,
      nowMs: now,
    });
    const details = await options.ytApi.getVideoDetails(options.accessToken, candidateIds);

    for (const detail of details) {
      if (detail.privacyStatus !== 'public') {
        result.skippedNotPublic += 1;
        continue;
      }
      const pubMs = detail.publishedAt ? Date.parse(detail.publishedAt) : 0;
      if (!pubMs || pubMs < enabledAt) {
        result.skippedOld += 1;
        continue;
      }
      const rendered = templateText
        .replace(/\{\{\s*title\s*\}\}/gi, detail.title)
        .replace(/\{\{\s*channel\s*\}\}/gi, options.channel.title)
        .slice(0, 1000);

      try {
        await consumeQuotaOrThrow({
          store: options.store,
          channelId: options.channel.id,
          endpoint: 'commentThreads.insert',
          isBackground: options.isBackground,
          nowMs: now,
        });
        const posted = await options.ytApi.createTopLevelComment(options.accessToken, detail.id, rendered);
        await options.store.addYouTubeFirstComment({
          channelId: options.channel.id,
          videoId: detail.id,
          commentId: posted.id || null,
          templateText: rendered,
          status: 'posted',
        });
        await options.store.addYouTubeLog({
          channelId: options.channel.id,
          commentId: posted.id || `first:${detail.id}`,
          videoId: detail.id,
          authorName: options.channel.title,
          incomingText: `New public upload: ${detail.title}`,
          matchedRuleName: 'Auto First Comment',
          replyText: rendered,
          status: 'posted',
        });
        result.posted += 1;
      } catch (err) {
        if (err instanceof YouTubeQuotaExceededError) {
          result.quotaStopped = true;
          break;
        }
        if (handleQuotaError(err)) {
          await markQuotaExhaustedForToday({
            store: options.store,
            channelId: options.channel.id,
            endpoint: 'commentThreads.insert',
            nowMs: now,
          });
          result.quotaStopped = true;
          break;
        }
        await options.store.addYouTubeFirstComment({
          channelId: options.channel.id,
          videoId: detail.id,
          templateText: rendered,
          status: 'error',
          errorMessage: err instanceof Error ? err.message : 'Failed to post first comment.',
        });
        await options.store.addYouTubeLog({
          channelId: options.channel.id,
          commentId: `first:${detail.id}`,
          videoId: detail.id,
          authorName: options.channel.title,
          incomingText: `New public upload: ${detail.title}`,
          matchedRuleName: 'Auto First Comment',
          status: 'error',
          errorMessage: err instanceof Error ? err.message : 'Failed to post first comment.',
        });
      }
    }
  } catch (err) {
    if (err instanceof YouTubeQuotaExceededError) {
      result.quotaStopped = true;
      return result;
    }
    if (handleQuotaError(err)) {
      await markQuotaExhaustedForToday({
        store: options.store,
        channelId: options.channel.id,
        endpoint: 'videos.list',
        nowMs: now,
      });
      result.quotaStopped = true;
      return result;
    }
    throw err;
  }

  return result;
}

// ---------------- Feature #5: Growth Alerts ----------------

export interface GrowthPassResult {
  enabled: boolean;
  skippedAlreadyCaptured: boolean;
  capturedVideos: number;
  alertsCreated: number;
  baselineViews: number;
  quotaStopped: boolean;
}

export async function runGrowthAlertsPass(options: {
  channel: YouTubeChannelRecord;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  accessToken: string;
  force?: boolean;
  isBackground?: boolean;
  nowMs?: number;
}): Promise<GrowthPassResult> {
  const now = options.nowMs ?? Date.now();
  const metricDate = getUtcDateKey(now);
  const setting = await options.store.getYouTubeFeatureSetting<YouTubeGrowthConfig>(
    options.channel.id,
    'growth_alerts'
  );
  const cfg: YouTubeGrowthConfig = {
    thresholdPct: Math.min(Math.max(Number(setting?.config?.thresholdPct ?? DEFAULT_GROWTH_CONFIG.thresholdPct) || 50, 10), 90),
    minBaselineVideos: Math.min(Math.max(Number(setting?.config?.minBaselineVideos ?? DEFAULT_GROWTH_CONFIG.minBaselineVideos) || 3, 2), 20),
    maxVideoAgeDays: Math.min(Math.max(Number(setting?.config?.maxVideoAgeDays ?? DEFAULT_GROWTH_CONFIG.maxVideoAgeDays) || 30, 3), 180),
  };

  const result: GrowthPassResult = {
    enabled: Boolean(setting?.enabled),
    skippedAlreadyCaptured: false,
    capturedVideos: 0,
    alertsCreated: 0,
    baselineViews: 0,
    quotaStopped: false,
  };

  if (!options.force && !setting?.enabled) return result;
  if (!options.force && (await options.store.hasYouTubeMetricsForDate(options.channel.id, metricDate))) {
    result.skippedAlreadyCaptured = true;
    return result;
  }

  try {
    const uploadsIdCached = await withYouTubeCache({
      store: options.store,
      cacheKey: `yt:uploads_pl:${options.channel.id}`,
      channelId: options.channel.id,
      ttlMs: 24 * 60 * 60 * 1000,
      nowMs: now,
      loader: async () => {
        await consumeQuotaOrThrow({
          store: options.store,
          channelId: options.channel.id,
          endpoint: 'channels.list',
          isBackground: options.isBackground,
          nowMs: now,
        });
        return options.ytApi.getUploadsPlaylistId(options.accessToken, options.channel.channelId);
      },
    });
    if (!uploadsIdCached.data) return result;

    const listCached = await withYouTubeCache({
      store: options.store,
      cacheKey: `yt:growth_ids:${options.channel.id}`,
      channelId: options.channel.id,
      ttlMs: 60 * 60 * 1000,
      forceRefresh: options.force,
      nowMs: now,
      loader: async () => {
        await consumeQuotaOrThrow({
          store: options.store,
          channelId: options.channel.id,
          endpoint: 'playlistItems.list',
          isBackground: options.isBackground,
          nowMs: now,
        });
        return options.ytApi.listUploadsPlaylist(options.accessToken, uploadsIdCached.data!, 50);
      },
    });

    const ids = listCached.data.map((v) => v.id);
    if (ids.length === 0) return result;

    await consumeQuotaOrThrow({
      store: options.store,
      channelId: options.channel.id,
      endpoint: 'videos.list',
      isBackground: options.isBackground,
      nowMs: now,
    });
    const details = await options.ytApi.getVideoDetails(options.accessToken, ids);
    const publicVideos = details.filter((d) => !d.privacyStatus || d.privacyStatus === 'public');

    for (const v of publicVideos) {
      await options.store.upsertYouTubeVideoMetric({
        channelId: options.channel.id,
        videoId: v.id,
        metricDate,
        publishedAt: v.publishedAt,
        title: v.title,
        views: v.views,
        likes: v.likes,
        comments: v.comments,
      });
      result.capturedVideos += 1;
    }

    const matureViews = publicVideos
      .filter((v) => {
        const pubMs = v.publishedAt ? Date.parse(v.publishedAt) : 0;
        const ageDays = pubMs ? (now - pubMs) / (24 * 60 * 60 * 1000) : 99;
        return ageDays >= 2;
      })
      .map((v) => v.views);

    if (matureViews.length < cfg.minBaselineVideos) {
      return result;
    }

    const baselineViews = computeMedian(matureViews);
    result.baselineViews = baselineViews;
    if (baselineViews <= 0) return result;

    const cutoffViews = baselineViews * (cfg.thresholdPct / 100);
    for (const v of publicVideos) {
      const pubMs = v.publishedAt ? Date.parse(v.publishedAt) : 0;
      const ageDays = pubMs ? (now - pubMs) / (24 * 60 * 60 * 1000) : 0;
      if (ageDays < 2 || ageDays > cfg.maxVideoAgeDays) continue;
      if (v.views < cutoffViews) {
        const pct = Math.round((v.views / baselineViews) * 100);
        const created = await options.store.addYouTubeGrowthAlert({
          channelId: options.channel.id,
          videoId: v.id,
          metricDate,
          metricReason: `Views (${v.views.toLocaleString()}) are at ${pct}% of your channel median (${baselineViews.toLocaleString()}) — consider testing a new title or thumbnail.`,
          baselineViews,
          actualViews: v.views,
        });
        if (created) result.alertsCreated += 1;
      }
    }
  } catch (err) {
    if (err instanceof YouTubeQuotaExceededError) {
      result.quotaStopped = true;
      return result;
    }
    if (handleQuotaError(err)) {
      await markQuotaExhaustedForToday({
        store: options.store,
        channelId: options.channel.id,
        endpoint: 'videos.list',
        nowMs: now,
      });
      result.quotaStopped = true;
      return result;
    }
    throw err;
  }

  return result;
}

// ---------------- Feature #6: Live Chat Bot Single Tick ----------------

export interface LiveChatTickResult {
  polled: number;
  replied: number;
  skippedOwn: number;
  skippedCooldown: number;
  deletedSpam: number;
  nextPageToken: string | null;
  pollingIntervalMillis: number;
  quotaStopped: boolean;
}

export async function runLiveChatBotTick(options: {
  channel: YouTubeChannelRecord;
  session: YouTubeLiveBotSessionRecord;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  accessToken: string;
  cooldowns: LiveChatCooldownTracker;
  isBackground?: boolean;
  nowMs?: number;
}): Promise<LiveChatTickResult> {
  const now = options.nowMs ?? Date.now();
  const setting = await options.store.getYouTubeFeatureSetting<YouTubeLiveBotConfig>(
    options.channel.id,
    'live_chat_bot'
  );
  const cfg = normalizeLiveBotConfig(setting?.config ?? DEFAULT_LIVE_BOT_CONFIG);

  const out: LiveChatTickResult = {
    polled: 0,
    replied: 0,
    skippedOwn: 0,
    skippedCooldown: 0,
    deletedSpam: 0,
    nextPageToken: options.session.nextPageToken,
    pollingIntervalMillis: Math.max(5000, cfg.pollIntervalSec * 1000),
    quotaStopped: false,
  };

  if (!setting?.enabled) {
    return out;
  }

  try {
    await consumeQuotaOrThrow({
      store: options.store,
      channelId: options.channel.id,
      endpoint: 'liveChatMessages.list',
      isBackground: options.isBackground,
      nowMs: now,
    });
    const chat = await options.ytApi.listLiveChatMessages(
      options.accessToken,
      options.session.liveChatId,
      options.session.nextPageToken
    );
    out.nextPageToken = chat.nextPageToken;
    out.pollingIntervalMillis = Math.max(chat.pollingIntervalMillis, cfg.pollIntervalSec * 1000, 5000);

    await options.store.updateYouTubeLiveBotSession(options.session.id, {
      nextPageToken: chat.nextPageToken,
      lastError: null,
    });

    for (const msg of chat.items) {
      out.polled += 1;
      // Ignore messages published before this bot session started (prevents replaying old chat history)
      if (msg.publishedAtMs < options.session.startedAt - 2000) continue;

      // Strict loop protection: never respond to own channel messages
      if (msg.authorChannelId && msg.authorChannelId === options.channel.channelId) {
        out.skippedOwn += 1;
        continue;
      }

      const eventKey = `ytlive:${options.channel.id}:${msg.id}`;
      if (!(await options.store.markEventProcessedIfNew(eventKey, options.channel.id))) {
        continue;
      }

      // Separate live-chat spam handling (liveChatMessages.delete, NOT comments.setModerationStatus)
      if (cfg.spamModEnabled && matchesLiveChatSpam(msg.text, cfg.bannedWords)) {
        try {
          await consumeQuotaOrThrow({
            store: options.store,
            channelId: options.channel.id,
            endpoint: 'liveChatMessages.delete',
            isBackground: options.isBackground,
            nowMs: now,
          });
          await options.ytApi.deleteLiveChatMessage(options.accessToken, msg.id);
          await options.store.addYouTubeLiveBotLog({
            channelId: options.channel.id,
            liveChatId: options.session.liveChatId,
            messageId: msg.id,
            authorChannelId: msg.authorChannelId,
            authorName: msg.authorName,
            command: '[spam]',
            replyText: 'Deleted spam message from live chat',
            status: 'deleted_spam',
          });
          out.deletedSpam += 1;
        } catch (err) {
          if (err instanceof YouTubeQuotaExceededError || handleQuotaError(err)) {
            out.quotaStopped = true;
            break;
          }
          await options.store.addYouTubeLiveBotLog({
            channelId: options.channel.id,
            liveChatId: options.session.liveChatId,
            messageId: msg.id,
            authorChannelId: msg.authorChannelId,
            authorName: msg.authorName,
            command: '[spam]',
            replyText: err instanceof Error ? err.message : 'Delete failed',
            status: 'error',
          });
        }
        continue;
      }

      const matched = matchLiveChatCommand(msg.text, cfg.commands);
      if (!matched) continue;

      const authorKey = msg.authorChannelId || msg.authorName.toLowerCase();
      if (
        !options.cooldowns.canReply({
          authorKey,
          command: matched.command,
          nowMs: Date.now(),
          userCooldownSec: cfg.userCooldownSec,
          globalCooldownSec: cfg.globalCooldownSec,
        })
      ) {
        out.skippedCooldown += 1;
        await options.store.addYouTubeLiveBotLog({
          channelId: options.channel.id,
          liveChatId: options.session.liveChatId,
          messageId: msg.id,
          authorChannelId: msg.authorChannelId,
          authorName: msg.authorName,
          command: matched.command,
          status: 'skipped_cooldown',
        });
        continue;
      }

      try {
        await consumeQuotaOrThrow({
          store: options.store,
          channelId: options.channel.id,
          endpoint: 'liveChatMessages.insert',
          isBackground: options.isBackground,
          nowMs: now,
        });
        await options.ytApi.sendLiveChatMessage(options.accessToken, options.session.liveChatId, matched.replyText);
        options.cooldowns.recordReply(authorKey, matched.command, Date.now());
        await options.store.addYouTubeLiveBotLog({
          channelId: options.channel.id,
          liveChatId: options.session.liveChatId,
          messageId: msg.id,
          authorChannelId: msg.authorChannelId,
          authorName: msg.authorName,
          command: matched.command,
          replyText: matched.replyText,
          status: 'replied',
        });
        out.replied += 1;
      } catch (err) {
        if (err instanceof YouTubeQuotaExceededError) {
          out.quotaStopped = true;
          break;
        }
        if (handleQuotaError(err)) {
          await markQuotaExhaustedForToday({
            store: options.store,
            channelId: options.channel.id,
            endpoint: 'liveChatMessages.insert',
            nowMs: now,
          });
          out.quotaStopped = true;
          break;
        }
        await options.store.addYouTubeLiveBotLog({
          channelId: options.channel.id,
          liveChatId: options.session.liveChatId,
          messageId: msg.id,
          authorChannelId: msg.authorChannelId,
          authorName: msg.authorName,
          command: matched.command,
          replyText: err instanceof Error ? err.message : 'Send failed',
          status: 'error',
        });
      }
    }
  } catch (err) {
    if (err instanceof YouTubeQuotaExceededError) {
      out.quotaStopped = true;
      await options.store.updateYouTubeLiveBotSession(options.session.id, {
        lastError: err.message,
      });
      return out;
    }
    if (handleQuotaError(err)) {
      await markQuotaExhaustedForToday({
        store: options.store,
        channelId: options.channel.id,
        endpoint: 'liveChatMessages.list',
        nowMs: now,
      });
      out.quotaStopped = true;
      await options.store.updateYouTubeLiveBotSession(options.session.id, {
        lastError: 'YouTube daily quota exceeded.',
      });
      return out;
    }
    if (err instanceof YouTubeApiError && (err.status === 403 || err.status === 404)) {
      await options.store.updateYouTubeLiveBotSession(options.session.id, {
        status: 'ended',
        stoppedAt: Date.now(),
        lastError: err.message,
      });
      return out;
    }
    throw err;
  }

  return out;
}
