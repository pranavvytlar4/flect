/**
 * YouTube Comment Moderation rule evaluator (pure, deterministic).
 * Always defaults to `heldForReview` (reversible via `published`); NEVER deletes or rejects.
 */

import type { YouTubeModerationConfig } from '../types';
import type { YouTubeCommentItem } from './youtubeApi';

export const DEFAULT_MODERATION_CONFIG: YouTubeModerationConfig = {
  bannedWords: [],
  scamLinksEnabled: true,
  selfPromoEnabled: true,
  repeatSpamThreshold: 3,
  trustedAuthors: [],
  dryRun: true,
};

export function normalizeModerationConfig(raw: Partial<YouTubeModerationConfig> | null | undefined): YouTubeModerationConfig {
  const bannedWords = Array.isArray(raw?.bannedWords)
    ? Array.from(new Set(raw.bannedWords.map((w) => String(w).trim().toLowerCase()).filter(Boolean))).slice(0, 100)
    : [];
  const trustedAuthors = Array.isArray(raw?.trustedAuthors)
    ? Array.from(new Set(raw.trustedAuthors.map((w) => String(w).trim()).filter(Boolean))).slice(0, 100)
    : [];
  const threshold = Number(raw?.repeatSpamThreshold);
  return {
    bannedWords,
    scamLinksEnabled: raw?.scamLinksEnabled !== false,
    selfPromoEnabled: raw?.selfPromoEnabled !== false,
    repeatSpamThreshold: Number.isFinite(threshold) ? Math.min(Math.max(Math.floor(threshold), 2), 10) : 3,
    trustedAuthors,
    dryRun: raw?.dryRun !== false,
  };
}

const SCAM_LINK_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: 'scam_link:shortener', re: /\b(?:bit\.ly|tinyurl\.com|t\.co|rb\.gy|cutt\.ly|is\.gd|shorturl\.at)\/\S+/i },
  { label: 'scam_link:messaging_promo', re: /\b(?:t\.me|telegram\.me|wa\.me|chat\.whatsapp\.com)\/\S+/i },
  { label: 'scam_link:crypto_giveaway', re: /\b(?:free\s*(?:crypto|btc|bitcoin|eth|usdt|nitro|robux|uc|diamonds)|claim\s+(?:your|free)\s+(?:prize|gift|reward|crypto)|airdrop\s+claim|whatsapp\s*\+?\d{7,})\b/i },
  { label: 'scam_link:suspicious_url', re: /https?:\/\/[^\s]*(?:giveaway|free-?nitro|claim-?bonus|invest-?fast|double-?btc)/i },
];

const SELF_PROMO_PATTERNS: RegExp[] = [
  /\b(?:sub\s*4\s*sub|sub\s+for\s+sub|follow\s+for\s+follow|f4f)\b/i,
  /\b(?:check\s+out\s+my\s+(?:channel|video|music|beats)|visit\s+my\s+channel|subscribe\s+to\s+my\s+channel|plz\s+sub\s+me)\b/i,
  /\b(?:dm\s+me\s+on\s+(?:telegram|whatsapp|insta)|message\s+me\s+on\s+whatsapp)\b/i,
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeCommentForRepeat(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, '').trim();
}

export function isTrustedAuthor(
  comment: Pick<YouTubeCommentItem, 'authorChannelId' | 'authorName'>,
  trustedAuthors: string[]
): boolean {
  if (!trustedAuthors.length) return false;
  const authorId = (comment.authorChannelId || '').trim().toLowerCase();
  const authorName = (comment.authorName || '').trim().toLowerCase().replace(/^@+/, '');
  return trustedAuthors.some((entry) => {
    const norm = entry.trim().toLowerCase().replace(/^@+/, '');
    if (!norm) return false;
    return (authorId && authorId === entry.trim().toLowerCase()) || (authorName && authorName === norm);
  });
}

export interface ModerationMatchResult {
  matchedRule: string;
}

export function evaluateCommentModeration(options: {
  comment: YouTubeCommentItem;
  ownerChannelId: string;
  config: YouTubeModerationConfig;
  recentAuthorTextCounts?: Map<string, number>;
}): ModerationMatchResult | null {
  const { comment, ownerChannelId, config, recentAuthorTextCounts } = options;

  // Never moderate channel owner's own comments
  if (comment.authorChannelId && comment.authorChannelId === ownerChannelId) {
    return null;
  }

  // Trusted authors are always exempt
  if (isTrustedAuthor(comment, config.trustedAuthors)) {
    return null;
  }

  const text = (comment.text || '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  // 1. Banned words (word/phrase boundary aware)
  for (const word of config.bannedWords) {
    const w = word.trim().toLowerCase();
    if (!w) continue;
    const isSimpleWord = /^[\p{L}\p{N}_-]+$/u.test(w);
    if (isSimpleWord) {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(w)}([^\\p{L}\\p{N}]|$)`, 'iu');
      if (re.test(text)) return { matchedRule: `banned_word:${w}` };
    } else if (lower.includes(w)) {
      return { matchedRule: `banned_word:${w}` };
    }
  }

  // 2. Scam / phishing links
  if (config.scamLinksEnabled) {
    for (const pat of SCAM_LINK_PATTERNS) {
      if (pat.re.test(text)) return { matchedRule: pat.label };
    }
  }

  // 3. Self-promo
  if (config.selfPromoEnabled) {
    for (const re of SELF_PROMO_PATTERNS) {
      if (re.test(text)) return { matchedRule: 'self_promo' };
    }
  }

  // 4. Repeat spam from same author
  if (recentAuthorTextCounts) {
    const norm = normalizeCommentForRepeat(text);
    if (norm.length >= 6) {
      const key = `${comment.authorChannelId || comment.authorName.toLowerCase()}::${norm}`;
      const count = recentAuthorTextCounts.get(key) ?? 0;
      if (count >= config.repeatSpamThreshold) {
        return { matchedRule: `repeat_spam:${count}x` };
      }
    }
  }

  return null;
}

export function buildRepeatTextCounts(comments: YouTubeCommentItem[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of comments) {
    const norm = normalizeCommentForRepeat(c.text || '');
    if (norm.length < 6) continue;
    const key = `${c.authorChannelId || c.authorName.toLowerCase()}::${norm}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}
