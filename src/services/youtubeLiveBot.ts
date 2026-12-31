/**
 * YouTube Live Chat Bot command parser, cooldowns, loop protection & spam guard.
 * Note: Live chat messages are separate from video comments; live moderation uses
 * liveChatMessages.delete (50 units) rather than comments.setModerationStatus.
 */

import type { YouTubeLiveBotConfig } from '../types';

export const DEFAULT_LIVE_BOT_CONFIG: YouTubeLiveBotConfig = {
  commands: {
    '!discord': 'Join our Discord server! (Update this link in Live Chat Bot settings)',
    '!specs': 'PC specs coming soon! (Update in Live Chat Bot settings)',
    '!ip': 'Server IP coming soon! (Update in Live Chat Bot settings)',
    '!rank': 'Check my current rank on screen!',
  },
  userCooldownSec: 30,
  globalCooldownSec: 5,
  pollIntervalSec: 10,
  spamModEnabled: false,
  bannedWords: [],
};

export function normalizeLiveBotConfig(raw: Partial<YouTubeLiveBotConfig> | null | undefined): YouTubeLiveBotConfig {
  const cmds: Record<string, string> = {};
  const src = raw?.commands && typeof raw.commands === 'object' ? raw.commands : DEFAULT_LIVE_BOT_CONFIG.commands;
  for (const [k, v] of Object.entries(src)) {
    const key = k.trim().toLowerCase();
    const val = String(v ?? '').trim().slice(0, 200);
    if (key.startsWith('!') && key.length >= 2 && key.length <= 24 && val) {
      cmds[key] = val;
    }
  }
  const userCd = Number(raw?.userCooldownSec);
  const globalCd = Number(raw?.globalCooldownSec);
  const pollSec = Number(raw?.pollIntervalSec);
  return {
    commands: Object.keys(cmds).length > 0 ? cmds : { ...DEFAULT_LIVE_BOT_CONFIG.commands },
    userCooldownSec: Number.isFinite(userCd) ? Math.min(Math.max(Math.floor(userCd), 5), 600) : 30,
    globalCooldownSec: Number.isFinite(globalCd) ? Math.min(Math.max(Math.floor(globalCd), 2), 120) : 5,
    pollIntervalSec: Number.isFinite(pollSec) ? Math.min(Math.max(Math.floor(pollSec), 5), 60) : 10,
    spamModEnabled: raw?.spamModEnabled === true,
    bannedWords: Array.isArray(raw?.bannedWords)
      ? Array.from(new Set(raw.bannedWords.map((w) => String(w).trim().toLowerCase()).filter(Boolean))).slice(0, 80)
      : [],
  };
}

export function matchLiveChatCommand(
  messageText: string,
  commands: Record<string, string>
): { command: string; replyText: string } | null {
  const trimmed = (messageText || '').trim();
  if (!trimmed.startsWith('!')) return null;
  const token = trimmed.split(/\s+/)[0].toLowerCase();
  const reply = commands[token];
  if (!reply) return null;
  return { command: token, replyText: reply.slice(0, 200) };
}

export function matchesLiveChatSpam(messageText: string, bannedWords: string[]): boolean {
  const lower = (messageText || '').toLowerCase();
  if (!lower) return false;
  if (/(?:bit\.ly|tinyurl\.com|t\.me|wa\.me)\/\S+/i.test(lower)) return true;
  if (/\b(?:free\s+(?:nitro|robux|uc|btc|crypto)|sub\s*4\s*sub)\b/i.test(lower)) return true;
  return bannedWords.some((w) => w && lower.includes(w.toLowerCase()));
}

export class LiveChatCooldownTracker {
  private lastGlobalAt = 0;
  private readonly lastUserCommandAt = new Map<string, number>();

  canReply(options: {
    authorKey: string;
    command: string;
    nowMs: number;
    userCooldownSec: number;
    globalCooldownSec: number;
  }): boolean {
    if (options.nowMs - this.lastGlobalAt < options.globalCooldownSec * 1000) {
      return false;
    }
    const key = `${options.authorKey}::${options.command}`;
    const last = this.lastUserCommandAt.get(key) ?? 0;
    if (options.nowMs - last < options.userCooldownSec * 1000) {
      return false;
    }
    return true;
  }

  recordReply(authorKey: string, command: string, nowMs: number): void {
    this.lastGlobalAt = nowMs;
    const key = `${authorKey}::${command}`;
    this.lastUserCommandAt.set(key, nowMs);
    if (this.lastUserCommandAt.size > 500) {
      const oldest = this.lastUserCommandAt.keys().next().value;
      if (oldest) this.lastUserCommandAt.delete(oldest);
    }
  }
}
