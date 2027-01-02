/**
 * Shared YouTube Data API v3 daily quota tracker, cache helper, and safety limits.
 *
 * Google Cloud YouTube Data API default pool: 10,000 units/day shared across the
 * whole app, resetting at midnight Pacific Time (America/Los_Angeles).
 */

import type { AutomationStore } from '../db';
import type { YouTubeQuotaSummary } from '../types';

export const GLOBAL_QUOTA_CHANNEL_ID = '__global__';
export const DEFAULT_YOUTUBE_DAILY_QUOTA = 10_000;
export const DEFAULT_BACKGROUND_QUOTA_RESERVE = 500;

export const YOUTUBE_QUOTA_COSTS = {
  'channels.list': 1,
  'playlistItems.list': 1,
  'commentThreads.list': 1,
  'videos.list': 1,
  'liveBroadcasts.list': 1,
  'liveBroadcasts.update': 1,
  'liveBroadcasts.transition': 1,
  'superChatEvents.list': 1,
  'liveChatMessages.list': 1,
  'thumbnails.set': 50,
  'comments.setModerationStatus': 50,
  'videos.update': 50,
  'commentThreads.insert': 50,
  'comments.insert': 50,
  'liveChatMessages.insert': 50,
  'liveChatMessages.delete': 50,
  'liveChatBans.insert': 200,
} as const;

export type YouTubeQuotaEndpoint = keyof typeof YOUTUBE_QUOTA_COSTS;

export class YouTubeQuotaExceededError extends Error {
  readonly status = 429;
  readonly remaining: number;
  readonly required: number;
  readonly quotaDatePt: string;

  constructor(message: string, details: { remaining: number; required: number; quotaDatePt: string }) {
    super(message);
    this.name = 'YouTubeQuotaExceededError';
    this.remaining = details.remaining;
    this.required = details.required;
    this.quotaDatePt = details.quotaDatePt;
  }
}

const ptDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getPacificQuotaDate(nowMs = Date.now()): string {
  const parts = ptDateFormatter.formatToParts(new Date(nowMs));
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export async function getQuotaSummary(options: {
  store: AutomationStore;
  channelId: string;
  dailyLimit?: number;
  reserve?: number;
  nowMs?: number;
}): Promise<YouTubeQuotaSummary> {
  const quotaDatePt = getPacificQuotaDate(options.nowMs);
  const dailyLimit = Math.max(100, options.dailyLimit ?? DEFAULT_YOUTUBE_DAILY_QUOTA);
  const reserve = Math.max(0, options.reserve ?? DEFAULT_BACKGROUND_QUOTA_RESERVE);
  const usage = await options.store.getYouTubeQuotaUsage(quotaDatePt, options.channelId);
  const remaining = Math.max(0, dailyLimit - usage.globalUnits);
  return {
    quotaDatePt,
    dailyLimit,
    reserve,
    globalUsed: usage.globalUnits,
    channelUsed: usage.channelUnits,
    remaining,
    backgroundAllowed: remaining > reserve,
    byEndpoint: usage.byEndpoint,
  };
}

export async function consumeQuotaOrThrow(options: {
  store: AutomationStore;
  channelId: string;
  endpoint: YouTubeQuotaEndpoint;
  units?: number;
  isBackground?: boolean;
  dailyLimit?: number;
  reserve?: number;
  nowMs?: number;
}): Promise<YouTubeQuotaSummary> {
  const units = options.units ?? YOUTUBE_QUOTA_COSTS[options.endpoint];
  const dailyLimit = Math.max(100, options.dailyLimit ?? DEFAULT_YOUTUBE_DAILY_QUOTA);
  const reserve = Math.max(0, options.reserve ?? DEFAULT_BACKGROUND_QUOTA_RESERVE);
  const quotaDatePt = getPacificQuotaDate(options.nowMs);
  const current = await options.store.getYouTubeQuotaUsage(quotaDatePt, options.channelId);
  const cap = options.isBackground ? Math.max(0, dailyLimit - reserve) : dailyLimit;

  if (current.globalUnits + units > cap) {
    const remaining = Math.max(0, dailyLimit - current.globalUnits);
    const label = options.isBackground
      ? `Daily YouTube API quota buffer reached (${current.globalUnits}/${dailyLimit} units used; ${reserve} reserved for manual actions). Resets at midnight Pacific Time.`
      : `Daily YouTube API quota exhausted (${current.globalUnits}/${dailyLimit} units used). Resets at midnight Pacific Time.`;
    throw new YouTubeQuotaExceededError(label, { remaining, required: units, quotaDatePt });
  }

  await options.store.incrementYouTubeQuota(quotaDatePt, options.channelId, options.endpoint, units);
  const nextGlobal = current.globalUnits + units;
  const nextChannel = current.channelUnits + units;
  const remaining = Math.max(0, dailyLimit - nextGlobal);
  return {
    quotaDatePt,
    dailyLimit,
    reserve,
    globalUsed: nextGlobal,
    channelUsed: nextChannel,
    remaining,
    backgroundAllowed: remaining > reserve,
    byEndpoint: {
      ...current.byEndpoint,
      [options.endpoint]: (current.byEndpoint[options.endpoint] || 0) + units,
    },
  };
}

export async function markQuotaExhaustedForToday(options: {
  store: AutomationStore;
  channelId: string;
  endpoint: YouTubeQuotaEndpoint;
  dailyLimit?: number;
  nowMs?: number;
}): Promise<void> {
  const dailyLimit = Math.max(100, options.dailyLimit ?? DEFAULT_YOUTUBE_DAILY_QUOTA);
  const quotaDatePt = getPacificQuotaDate(options.nowMs);
  const current = await options.store.getYouTubeQuotaUsage(quotaDatePt, options.channelId);
  const shortfall = Math.max(0, dailyLimit - current.globalUnits);
  if (shortfall > 0) {
    await options.store.incrementYouTubeQuota(quotaDatePt, options.channelId, options.endpoint, shortfall);
  }
}

export async function withYouTubeCache<T>(options: {
  store: AutomationStore;
  cacheKey: string;
  channelId: string;
  ttlMs: number;
  forceRefresh?: boolean;
  nowMs?: number;
  loader: () => Promise<T>;
}): Promise<{ data: T; fromCache: boolean }> {
  const now = options.nowMs ?? Date.now();
  if (!options.forceRefresh) {
    const hit = await options.store.getYouTubeCache(options.cacheKey, now);
    if (hit !== null) {
      try {
        return { data: JSON.parse(hit) as T, fromCache: true };
      } catch {
        // corrupt cache entry -> overwrite
      }
    }
  }
  const data = await options.loader();
  await options.store.setYouTubeCache(options.cacheKey, options.channelId, JSON.stringify(data), now + options.ttlMs);
  return { data, fromCache: false };
}
