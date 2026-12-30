/**
 * Per-user sliding-window rate limiter for AI thumbnail generations.
 * Protects API spend and enforces fair usage per signed-in creator account.
 */

export interface RateLimitStatus {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetInSec: number;
  reason?: string;
}

interface BucketEntry {
  timestamps: number[];
}

export class ThumbnailRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly dailyLimit: number;
  private readonly burstLimit: number;
  private readonly dayMs = 24 * 60 * 60 * 1000;
  private readonly burstMs = 5 * 60 * 1000;

  constructor(dailyLimit = 20, burstLimit = 5) {
    this.dailyLimit = Math.max(1, dailyLimit);
    this.burstLimit = Math.max(1, burstLimit);
  }

  private prune(key: string, now: number): number[] {
    const entry = this.buckets.get(key);
    if (!entry) return [];
    const cutoff = now - this.dayMs;
    const kept = entry.timestamps.filter((t) => t > cutoff);
    if (kept.length === 0) {
      this.buckets.delete(key);
    } else {
      entry.timestamps = kept;
    }
    return kept;
  }

  status(userKey: string, now = Date.now()): RateLimitStatus {
    const kept = this.prune(userKey, now);
    const remaining = Math.max(0, this.dailyLimit - kept.length);
    const oldestDay = kept[0] ?? now;
    const resetInSec = kept.length >= this.dailyLimit
      ? Math.max(1, Math.ceil((oldestDay + this.dayMs - now) / 1000))
      : 0;

    if (kept.length >= this.dailyLimit) {
      return {
        allowed: false,
        limit: this.dailyLimit,
        remaining: 0,
        resetInSec,
        reason: `Daily limit reached (${this.dailyLimit} thumbnails per 24h). Try again later.`,
      };
    }

    const burstCutoff = now - this.burstMs;
    const recent = kept.filter((t) => t > burstCutoff);
    if (recent.length >= this.burstLimit) {
      const burstReset = Math.max(1, Math.ceil((recent[0] + this.burstMs - now) / 1000));
      return {
        allowed: false,
        limit: this.dailyLimit,
        remaining,
        resetInSec: burstReset,
        reason: `Slow down — max ${this.burstLimit} generations every 5 minutes. Retry in ${burstReset}s.`,
      };
    }

    return {
      allowed: true,
      limit: this.dailyLimit,
      remaining,
      resetInSec: 0,
    };
  }

  consume(userKey: string, now = Date.now()): RateLimitStatus {
    const st = this.status(userKey, now);
    if (!st.allowed) return st;
    const entry = this.buckets.get(userKey);
    if (entry) {
      entry.timestamps.push(now);
    } else {
      this.buckets.set(userKey, { timestamps: [now] });
    }
    return {
      allowed: true,
      limit: this.dailyLimit,
      remaining: Math.max(0, st.remaining - 1),
      resetInSec: 0,
    };
  }
}
