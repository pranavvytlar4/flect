import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import type {
  AccountRecord,
  AnalyticsSummary,
  AuthMode,
  MessageChannel,
  MessageLogRecord,
  MessageLogStatus,
  PublicAccount,
  PublicYouTubeChannel,
  QuickReplyOption,
  RuleChannel,
  RuleMatchType,
  RuleRecord,
  SenderState,
  YouTubeChannelRecord,
  YouTubeLogRecord,
  YouTubeRuleRecord,
} from './types';

export interface UpsertAccountInput {
  igUserId: string;
  appScopedId?: string | null;
  username: string;
  accountType?: string | null;
  authMode?: AuthMode;
  accessTokenEnc: string;
  tokenExpiresAt: number;
}

export interface CreateRuleInput {
  accountId: string;
  name: string;
  matchType: RuleMatchType;
  keywords: string[];
  replyText: string;
  publicReplyText?: string | null;
  channels?: RuleChannel[];
  targetMediaId?: string | null;
  requireFollow?: boolean;
  followPromptText?: string | null;
  quickReplies?: QuickReplyOption[];
  priority?: number;
  caseSensitive?: boolean;
  isActive?: boolean;
}

export interface UpdateRuleInput {
  name?: string;
  matchType?: RuleMatchType;
  keywords?: string[];
  replyText?: string;
  publicReplyText?: string | null;
  channels?: RuleChannel[];
  targetMediaId?: string | null;
  requireFollow?: boolean;
  followPromptText?: string | null;
  quickReplies?: QuickReplyOption[];
  priority?: number;
  caseSensitive?: boolean;
  isActive?: boolean;
}

export interface UpdateAccountSettingsInput {
  isActive?: boolean;
  defaultReplyEnabled?: boolean;
  defaultReplyText?: string;
  cooldownSeconds?: number;
}

export interface AddMessageLogInput {
  accountId: string;
  channel?: MessageChannel;
  senderIgsid: string;
  incomingMid?: string | null;
  incomingText: string;
  matchedRuleId?: string | null;
  matchedRuleName?: string | null;
  replyText?: string | null;
  status: MessageLogStatus;
  errorMessage?: string | null;
}

export interface UpsertYouTubeChannelInput {
  channelId: string;
  title: string;
  handle?: string | null;
  accessTokenEnc: string;
  refreshTokenEnc?: string | null;
  tokenExpiresAt: number;
}

export interface CreateYouTubeRuleInput {
  channelId: string;
  name: string;
  matchType: RuleMatchType;
  keywords: string[];
  replyText: string;
  targetVideoId?: string | null;
  priority?: number;
  caseSensitive?: boolean;
  isActive?: boolean;
}

export interface UpdateYouTubeRuleInput {
  name?: string;
  matchType?: RuleMatchType;
  keywords?: string[];
  replyText?: string;
  targetVideoId?: string | null;
  priority?: number;
  caseSensitive?: boolean;
  isActive?: boolean;
}

export interface AddYouTubeLogInput {
  channelId: string;
  commentId: string;
  videoId?: string | null;
  authorName: string;
  incomingText: string;
  matchedRuleId?: string | null;
  matchedRuleName?: string | null;
  replyText?: string | null;
  status: MessageLogStatus;
  errorMessage?: string | null;
}

export interface AutomationStore {
  init(): Promise<void>;
  close(): Promise<void>;
  upsertAccount(input: UpsertAccountInput): Promise<{ account: AccountRecord; isNew: boolean }>;
  listAccounts(): Promise<AccountRecord[]>;
  getAccountById(id: string): Promise<AccountRecord | null>;
  getAccountByIgId(igId: string): Promise<AccountRecord | null>;
  updateAccountSettings(id: string, input: UpdateAccountSettingsInput): Promise<AccountRecord | null>;
  updateAccountToken(id: string, accessTokenEnc: string, tokenExpiresAt: number): Promise<void>;
  deleteAccount(id: string): Promise<boolean>;
  listExpiringAccounts(withinMs: number, now?: number): Promise<AccountRecord[]>;
  listRules(accountId: string): Promise<RuleRecord[]>;
  getRuleById(ruleId: string, accountId?: string): Promise<RuleRecord | null>;
  createRule(input: CreateRuleInput): Promise<RuleRecord>;
  updateRule(ruleId: string, accountId: string, input: UpdateRuleInput): Promise<RuleRecord | null>;
  deleteRule(ruleId: string, accountId: string): Promise<boolean>;
  seedDefaultRulesIfEmpty(accountId: string): Promise<void>;
  markEventProcessedIfNew(eventKey: string, accountId: string): Promise<boolean>;
  pruneOldProcessedEvents(olderThanMs: number): Promise<number>;
  getSenderState(accountId: string, senderIgsid: string): Promise<SenderState | null>;
  recordUserMessage(accountId: string, senderIgsid: string, timestampMs: number): Promise<void>;
  recordAutoReply(
    accountId: string,
    senderIgsid: string,
    timestampMs: number,
    ruleId: string | null
  ): Promise<void>;
  addMessageLog(input: AddMessageLogInput): Promise<MessageLogRecord>;
  listMessageLogs(accountId: string, limit?: number): Promise<MessageLogRecord[]>;
  deleteMessageLog(logId: string, accountId: string): Promise<boolean>;
  clearMessageLogs(accountId: string): Promise<number>;

  // YouTube
  upsertYouTubeChannel(input: UpsertYouTubeChannelInput): Promise<{ channel: YouTubeChannelRecord; isNew: boolean }>;
  listYouTubeChannels(): Promise<YouTubeChannelRecord[]>;
  getYouTubeChannelById(id: string): Promise<YouTubeChannelRecord | null>;
  updateYouTubeChannelActive(id: string, isActive: boolean): Promise<YouTubeChannelRecord | null>;
  updateYouTubeChannelToken(id: string, accessTokenEnc: string, tokenExpiresAt: number): Promise<void>;
  markYouTubeChannelPolled(id: string, timestampMs: number): Promise<void>;
  deleteYouTubeChannel(id: string): Promise<boolean>;
  listYouTubeRules(channelId: string): Promise<YouTubeRuleRecord[]>;
  getYouTubeRuleById(ruleId: string, channelId: string): Promise<YouTubeRuleRecord | null>;
  createYouTubeRule(input: CreateYouTubeRuleInput): Promise<YouTubeRuleRecord>;
  updateYouTubeRule(ruleId: string, channelId: string, input: UpdateYouTubeRuleInput): Promise<YouTubeRuleRecord | null>;
  deleteYouTubeRule(ruleId: string, channelId: string): Promise<boolean>;
  seedDefaultYouTubeRulesIfEmpty(channelId: string): Promise<void>;
  addYouTubeLog(input: AddYouTubeLogInput): Promise<YouTubeLogRecord>;
  listYouTubeLogs(channelId: string, limit?: number): Promise<YouTubeLogRecord[]>;
  deleteYouTubeLog(logId: string, channelId: string): Promise<boolean>;
  clearYouTubeLogs(channelId: string): Promise<number>;

  // Analytics
  getAnalytics(options: {
    accountIds: string[] | null;
    youtubeChannelIds: string[] | null;
    days?: number;
  }): Promise<AnalyticsSummary>;
}

interface AccountRow {
  id: string;
  ig_user_id: string;
  app_scoped_id: string | null;
  username: string;
  account_type: string | null;
  auth_mode: string | null;
  access_token_enc: string;
  token_expires_at: number | string;
  is_active: number;
  default_reply_enabled: number;
  default_reply_text: string;
  cooldown_seconds: number;
  created_at: number | string;
  updated_at: number | string;
}

interface RuleRow {
  id: string;
  account_id: string;
  name: string;
  match_type: string;
  keywords_json: string;
  reply_text: string;
  public_reply_text?: string | null;
  channels_json?: string | null;
  target_media_id?: string | null;
  require_follow?: number | null;
  follow_prompt_text?: string | null;
  quick_replies_json: string | null;
  priority: number;
  case_sensitive: number;
  is_active: number;
  created_at: number | string;
  updated_at: number | string;
}

interface MessageLogRow {
  id: string;
  account_id: string;
  channel?: string | null;
  sender_igsid: string;
  incoming_mid: string | null;
  incoming_text: string;
  matched_rule_id: string | null;
  matched_rule_name: string | null;
  reply_text: string | null;
  status: string;
  error_message: string | null;
  created_at: number | string;
}

interface SenderStateRow {
  account_id: string;
  sender_igsid: string;
  last_user_msg_at: number | string;
  last_auto_reply_at: number | string | null;
  last_rule_id: string | null;
}

interface YouTubeChannelRow {
  id: string;
  channel_id: string;
  title: string;
  handle: string | null;
  access_token_enc: string;
  refresh_token_enc: string | null;
  token_expires_at: number | string;
  is_active: number;
  last_polled_at: number | string | null;
  created_at: number | string;
  updated_at: number | string;
}

interface YouTubeRuleRow {
  id: string;
  channel_id: string;
  name: string;
  match_type: string;
  keywords_json: string;
  reply_text: string;
  target_video_id?: string | null;
  priority: number;
  case_sensitive: number;
  is_active: number;
  created_at: number | string;
  updated_at: number | string;
}

interface YouTubeLogRow {
  id: string;
  channel_id: string;
  comment_id: string;
  video_id: string | null;
  author_name: string;
  incoming_text: string;
  matched_rule_id: string | null;
  matched_rule_name: string | null;
  reply_text: string | null;
  status: string;
  error_message: string | null;
  created_at: number | string;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeChannels(raw?: RuleChannel[] | null): RuleChannel[] {
  const valid = new Set<RuleChannel>(['dm', 'comment', 'mention']);
  const filtered = (raw ?? []).filter((c): c is RuleChannel => valid.has(c));
  return filtered.length > 0 ? Array.from(new Set(filtered)) : ['dm'];
}

function mapAccountRow(row: AccountRow): AccountRecord {
  return {
    id: row.id,
    igUserId: row.ig_user_id,
    appScopedId: row.app_scoped_id,
    username: row.username,
    accountType: row.account_type,
    authMode: row.auth_mode === 'unified' ? 'unified' : 'instagram_login',
    accessTokenEnc: row.access_token_enc,
    tokenExpiresAt: Number(row.token_expires_at),
    isActive: Number(row.is_active) === 1,
    defaultReplyEnabled: Number(row.default_reply_enabled) === 1,
    defaultReplyText: row.default_reply_text,
    cooldownSeconds: Number(row.cooldown_seconds),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapRuleRow(row: RuleRow): RuleRecord {
  const parsedChannels = safeParseJson<RuleChannel[]>(row.channels_json, ['dm']);
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    matchType: row.match_type as RuleMatchType,
    keywords: safeParseJson<string[]>(row.keywords_json, []),
    replyText: row.reply_text,
    publicReplyText: row.public_reply_text ?? null,
    channels: normalizeChannels(parsedChannels),
    targetMediaId: row.target_media_id ?? null,
    requireFollow: Number(row.require_follow ?? 0) === 1,
    followPromptText: row.follow_prompt_text ?? null,
    quickReplies: safeParseJson<QuickReplyOption[]>(row.quick_replies_json, []),
    priority: Number(row.priority),
    caseSensitive: Number(row.case_sensitive) === 1,
    isActive: Number(row.is_active) === 1,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapMessageLogRow(row: MessageLogRow): MessageLogRecord {
  const ch = row.channel;
  const channel: MessageChannel =
    ch === 'ig_comment' || ch === 'ig_mention' || ch === 'yt_comment' ? ch : 'ig_dm';
  return {
    id: row.id,
    accountId: row.account_id,
    channel,
    senderIgsid: row.sender_igsid,
    incomingMid: row.incoming_mid,
    incomingText: row.incoming_text,
    matchedRuleId: row.matched_rule_id,
    matchedRuleName: row.matched_rule_name,
    replyText: row.reply_text,
    status: row.status as MessageLogStatus,
    errorMessage: row.error_message,
    createdAt: Number(row.created_at),
  };
}

function mapYouTubeChannelRow(row: YouTubeChannelRow): YouTubeChannelRecord {
  return {
    id: row.id,
    channelId: row.channel_id,
    title: row.title,
    handle: row.handle,
    accessTokenEnc: row.access_token_enc,
    refreshTokenEnc: row.refresh_token_enc,
    tokenExpiresAt: Number(row.token_expires_at),
    isActive: Number(row.is_active) === 1,
    lastPolledAt: row.last_polled_at !== null ? Number(row.last_polled_at) : null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapYouTubeRuleRow(row: YouTubeRuleRow): YouTubeRuleRecord {
  return {
    id: row.id,
    channelId: row.channel_id,
    name: row.name,
    matchType: row.match_type as RuleMatchType,
    keywords: safeParseJson<string[]>(row.keywords_json, []),
    replyText: row.reply_text,
    targetVideoId: row.target_video_id ?? null,
    priority: Number(row.priority),
    caseSensitive: Number(row.case_sensitive) === 1,
    isActive: Number(row.is_active) === 1,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapYouTubeLogRow(row: YouTubeLogRow): YouTubeLogRecord {
  return {
    id: row.id,
    channelId: row.channel_id,
    commentId: row.comment_id,
    videoId: row.video_id,
    authorName: row.author_name,
    incomingText: row.incoming_text,
    matchedRuleId: row.matched_rule_id,
    matchedRuleName: row.matched_rule_name,
    replyText: row.reply_text,
    status: row.status as MessageLogStatus,
    errorMessage: row.error_message,
    createdAt: Number(row.created_at),
  };
}

export function toPublicAccount(account: AccountRecord, now = Date.now()): PublicAccount {
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  let tokenStatus: PublicAccount['tokenStatus'] = 'valid';
  if (account.tokenExpiresAt === 0 || account.authMode === 'unified') {
    tokenStatus = 'never_expires';
  } else if (account.tokenExpiresAt <= now) {
    tokenStatus = 'expired';
  } else if (account.tokenExpiresAt - now <= sevenDaysMs) {
    tokenStatus = 'expiring_soon';
  }

  return {
    id: account.id,
    igUserId: account.igUserId,
    appScopedId: account.appScopedId,
    username: account.username,
    accountType: account.accountType,
    authMode: account.authMode,
    tokenExpiresAt: account.tokenExpiresAt,
    tokenStatus,
    isActive: account.isActive,
    defaultReplyEnabled: account.defaultReplyEnabled,
    defaultReplyText: account.defaultReplyText,
    cooldownSeconds: account.cooldownSeconds,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

export function toPublicYouTubeChannel(ch: YouTubeChannelRecord): PublicYouTubeChannel {
  return {
    id: ch.id,
    channelId: ch.channelId,
    title: ch.title,
    handle: ch.handle,
    tokenExpiresAt: ch.tokenExpiresAt,
    hasRefreshToken: Boolean(ch.refreshTokenEnc),
    isActive: ch.isActive,
    lastPolledAt: ch.lastPolledAt,
    createdAt: ch.createdAt,
    updatedAt: ch.updatedAt,
  };
}

function buildDefaultWelcomeRule(accountId: string): CreateRuleInput {
  return {
    accountId,
    name: 'Welcome & Help Menu',
    matchType: 'exact',
    keywords: ['hi', 'hello', 'hey', 'help', 'menu', 'start'],
    replyText:
      'Hi! Thanks for messaging @{{username}}. Tap an option below or type "pricing" or "support" to get quick info.',
    channels: ['dm'],
    quickReplies: [
      { title: 'Pricing', payload: 'pricing' },
      { title: 'Support', payload: 'support' },
    ],
    priority: 10,
    caseSensitive: false,
    isActive: true,
  };
}

function buildDefaultPricingRule(accountId: string): CreateRuleInput {
  return {
    accountId,
    name: 'Pricing Info (Example)',
    matchType: 'contains',
    keywords: ['price', 'pricing', 'cost', 'plans'],
    replyText: 'You can customize this auto-reply with your pricing or booking link!',
    publicReplyText: 'Just sent you a DM with the details!',
    channels: ['dm', 'comment'],
    priority: 20,
    caseSensitive: false,
    isActive: false,
  };
}

const ANALYTICS_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'your', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'from', 'they', 'them', 'what', 'when', 'where',
  'who', 'how', 'why', 'can', 'will', 'just', 'like', 'all', 'get', 'got', 'out',
  'about', 'into', 'also', 'please', 'thanks', 'thank', 'yes', 'yeah', 'yep', 'nah',
]);

function buildAnalyticsFromEvents(
  events: Array<{
    channel: MessageChannel;
    status: string;
    matchedRuleName: string | null;
    createdAt: number;
    senderKey?: string;
    senderLabel?: string;
    incomingText?: string;
    replyText?: string | null;
    errorMessage?: string | null;
  }>,
  days: number
): AnalyticsSummary {
  const safeDays = Math.min(Math.max(days, 1), 90);
  const now = new Date();
  const dailyMap = new Map<string, { date: string; replied: number; skipped: number; errors: number }>();
  for (let i = safeDays - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, { date: key, replied: 0, skipped: 0, errors: 0 });
  }

  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, replied: 0, total: 0 }));
  let replied = 0;
  let skipped = 0;
  let errors = 0;
  const byChannel = { ig_dm: 0, ig_comment: 0, ig_mention: 0, yt_comment: 0 };
  const ruleCounts = new Map<string, { name: string; channel: MessageChannel; count: number }>();
  const userMap = new Map<
    string,
    {
      key: string;
      label: string;
      channel: MessageChannel;
      count: number;
      repliedCount: number;
      daySet: Set<string>;
      lastAt: number;
      lastMessage: string;
    }
  >();
  const wordCounts = new Map<string, number>();

  for (const ev of events) {
    const dt = new Date(ev.createdAt);
    const dateKey = dt.toISOString().slice(0, 10);
    const hour = dt.getUTCHours();
    const bucket = dailyMap.get(dateKey);
    hourly[hour].total += 1;

    if (ev.status === 'replied') {
      replied += 1;
      byChannel[ev.channel] += 1;
      hourly[hour].replied += 1;
      if (bucket) bucket.replied += 1;
      const rName = ev.matchedRuleName || 'Default Fallback Reply';
      const rk = `${ev.channel}::${rName}`;
      const prev = ruleCounts.get(rk);
      if (prev) prev.count += 1;
      else ruleCounts.set(rk, { name: rName, channel: ev.channel, count: 1 });
    } else if (ev.status === 'error') {
      errors += 1;
      if (bucket) bucket.errors += 1;
    } else {
      skipped += 1;
      if (bucket) bucket.skipped += 1;
    }

    if (ev.senderKey) {
      const uk = `${ev.channel.startsWith('yt') ? 'yt' : 'ig'}::${ev.senderKey}`;
      const existing = userMap.get(uk);
      const label = ev.senderLabel || ev.senderKey;
      const msg = (ev.incomingText || '').trim();
      if (existing) {
        existing.count += 1;
        if (ev.status === 'replied') existing.repliedCount += 1;
        existing.daySet.add(dateKey);
        if (ev.createdAt >= existing.lastAt) {
          existing.lastAt = ev.createdAt;
          if (msg) existing.lastMessage = msg;
        }
      } else {
        userMap.set(uk, {
          key: uk,
          label,
          channel: ev.channel,
          count: 1,
          repliedCount: ev.status === 'replied' ? 1 : 0,
          daySet: new Set([dateKey]),
          lastAt: ev.createdAt,
          lastMessage: msg,
        });
      }
    }

    if (ev.incomingText) {
      const tokens = ev.incomingText
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && w.length <= 24 && !ANALYTICS_STOPWORDS.has(w));
      const seenInMsg = new Set(tokens);
      for (const w of seenInMsg) {
        wordCounts.set(w, (wordCounts.get(w) || 0) + 1);
      }
    }
  }

  const totalEvents = replied + skipped + errors;
  const matchRate = totalEvents > 0 ? Math.round((replied / totalEvents) * 100) : 0;
  const topRules = Array.from(ruleCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const daily = Array.from(dailyMap.values());
  const topDayEntry = daily
    .filter((d) => d.replied > 0)
    .sort((a, b) => b.replied - a.replied)[0] || null;
  const topChannelEntry = (Object.entries(byChannel) as Array<[MessageChannel, number]>)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])[0] || null;

  const allUsers = Array.from(userMap.values())
    .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt);
  const uniqueUsers = allUsers.length;
  const avgPerUser = uniqueUsers > 0 ? Number((totalEvents / uniqueUsers).toFixed(1)) : 0;
  const topCommenters = allUsers.slice(0, 10).map((u) => ({
    key: u.key,
    label: u.label,
    channel: u.channel,
    count: u.count,
    repliedCount: u.repliedCount,
    daysActive: u.daySet.size,
    lastAt: u.lastAt,
    lastMessage: u.lastMessage,
  }));
  const superfans = allUsers
    .filter((u) => u.daySet.size >= 2 || u.count >= 3)
    .slice(0, 8)
    .map((u) => ({
      key: u.key,
      label: u.label,
      channel: u.channel,
      count: u.count,
      daysActive: u.daySet.size,
      lastAt: u.lastAt,
    }));
  const topKeywords = Array.from(wordCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([word, count]) => ({ word, count }));

  const recentActivity = events
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 20)
    .map((ev) => ({
      channel: ev.channel,
      senderLabel: ev.senderLabel || ev.senderKey || 'User',
      incomingText: ev.incomingText || '',
      replyText: ev.replyText ?? null,
      matchedRuleName: ev.matchedRuleName,
      status: ev.status,
      errorMessage: ev.errorMessage ?? null,
      createdAt: ev.createdAt,
    }));

  return {
    days: safeDays,
    totals: { totalEvents, replied, skipped, errors, matchRate },
    byChannel,
    daily,
    topRules,
    highlights: {
      bestRule: topRules[0] || null,
      topDayReplies: topDayEntry ? { date: topDayEntry.date, count: topDayEntry.replied } : null,
      topChannel: topChannelEntry ? { channel: topChannelEntry[0], count: topChannelEntry[1] } : null,
    },
    hourly,
    recentActivity,
    audience: {
      totalComments: totalEvents,
      uniqueUsers,
      avgPerUser,
      topCommenters,
      superfans,
      topKeywords,
    },
  };
}

interface SqliteStatement {
  run(...params: unknown[]): { changes: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

export class SqliteAutomationStore implements AutomationStore {
  private readonly db: SqliteDatabase;

  constructor(databasePath: string) {
    if (databasePath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DatabaseSync } = require('node:sqlite') as {
      DatabaseSync: new (path: string) => SqliteDatabase;
    };
    this.db = new DatabaseSync(databasePath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (databasePath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.migrate();
  }

  async init(): Promise<void> {}

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        ig_user_id TEXT NOT NULL UNIQUE,
        app_scoped_id TEXT,
        username TEXT NOT NULL,
        account_type TEXT,
        auth_mode TEXT NOT NULL DEFAULT 'instagram_login',
        access_token_enc TEXT NOT NULL,
        token_expires_at INTEGER NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        default_reply_enabled INTEGER NOT NULL DEFAULT 0,
        default_reply_text TEXT NOT NULL DEFAULT 'Thanks for messaging us! Someone from our team will reply shortly.',
        cooldown_seconds INTEGER NOT NULL DEFAULT 10,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_accounts_app_scoped_id ON accounts(app_scoped_id);

      CREATE TABLE IF NOT EXISTS rules (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        name TEXT NOT NULL,
        match_type TEXT NOT NULL,
        keywords_json TEXT NOT NULL,
        reply_text TEXT NOT NULL,
        public_reply_text TEXT,
        channels_json TEXT NOT NULL DEFAULT '["dm"]',
        target_media_id TEXT,
        require_follow INTEGER NOT NULL DEFAULT 0,
        follow_prompt_text TEXT,
        quick_replies_json TEXT,
        priority INTEGER NOT NULL DEFAULT 100,
        case_sensitive INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_rules_account_priority ON rules(account_id, priority, created_at);

      CREATE TABLE IF NOT EXISTS processed_events (
        event_key TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_processed_events_created_at ON processed_events(created_at);

      CREATE TABLE IF NOT EXISTS sender_cooldowns (
        account_id TEXT NOT NULL,
        sender_igsid TEXT NOT NULL,
        last_user_msg_at INTEGER NOT NULL,
        last_auto_reply_at INTEGER,
        last_rule_id TEXT,
        PRIMARY KEY (account_id, sender_igsid),
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS message_logs (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        channel TEXT NOT NULL DEFAULT 'ig_dm',
        sender_igsid TEXT NOT NULL,
        incoming_mid TEXT,
        incoming_text TEXT NOT NULL,
        matched_rule_id TEXT,
        matched_rule_name TEXT,
        reply_text TEXT,
        status TEXT NOT NULL,
        error_message TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_message_logs_account_created ON message_logs(account_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS youtube_channels (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        handle TEXT,
        access_token_enc TEXT NOT NULL,
        refresh_token_enc TEXT,
        token_expires_at INTEGER NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_polled_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS youtube_rules (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        name TEXT NOT NULL,
        match_type TEXT NOT NULL,
        keywords_json TEXT NOT NULL,
        reply_text TEXT NOT NULL,
        target_video_id TEXT,
        priority INTEGER NOT NULL DEFAULT 100,
        case_sensitive INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (channel_id) REFERENCES youtube_channels(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_youtube_rules_channel_priority ON youtube_rules(channel_id, priority, created_at);

      CREATE TABLE IF NOT EXISTS youtube_logs (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        comment_id TEXT NOT NULL,
        video_id TEXT,
        author_name TEXT NOT NULL,
        incoming_text TEXT NOT NULL,
        matched_rule_id TEXT,
        matched_rule_name TEXT,
        reply_text TEXT,
        status TEXT NOT NULL,
        error_message TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (channel_id) REFERENCES youtube_channels(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_youtube_logs_channel_created ON youtube_logs(channel_id, created_at DESC);
    `);

    const accCols = this.db.prepare("PRAGMA table_info('accounts')").all() as Array<{ name: string }>;
    if (!accCols.some((c) => c.name === 'auth_mode')) {
      this.db.exec("ALTER TABLE accounts ADD COLUMN auth_mode TEXT NOT NULL DEFAULT 'instagram_login'");
    }
    const ruleCols = this.db.prepare("PRAGMA table_info('rules')").all() as Array<{ name: string }>;
    if (!ruleCols.some((c) => c.name === 'public_reply_text')) {
      this.db.exec('ALTER TABLE rules ADD COLUMN public_reply_text TEXT');
    }
    if (!ruleCols.some((c) => c.name === 'channels_json')) {
      this.db.exec("ALTER TABLE rules ADD COLUMN channels_json TEXT NOT NULL DEFAULT '[\"dm\"]'");
    }
    if (!ruleCols.some((c) => c.name === 'target_media_id')) {
      this.db.exec('ALTER TABLE rules ADD COLUMN target_media_id TEXT');
    }
    if (!ruleCols.some((c) => c.name === 'require_follow')) {
      this.db.exec('ALTER TABLE rules ADD COLUMN require_follow INTEGER NOT NULL DEFAULT 0');
    }
    if (!ruleCols.some((c) => c.name === 'follow_prompt_text')) {
      this.db.exec('ALTER TABLE rules ADD COLUMN follow_prompt_text TEXT');
    }
    const ytRuleCols = this.db.prepare("PRAGMA table_info('youtube_rules')").all() as Array<{ name: string }>;
    if (!ytRuleCols.some((c) => c.name === 'target_video_id')) {
      this.db.exec('ALTER TABLE youtube_rules ADD COLUMN target_video_id TEXT');
    }
    const logCols = this.db.prepare("PRAGMA table_info('message_logs')").all() as Array<{ name: string }>;
    if (!logCols.some((c) => c.name === 'channel')) {
      this.db.exec("ALTER TABLE message_logs ADD COLUMN channel TEXT NOT NULL DEFAULT 'ig_dm'");
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }

  async upsertAccount(input: UpsertAccountInput): Promise<{ account: AccountRecord; isNew: boolean }> {
    const now = Date.now();
    const authMode = input.authMode ?? 'instagram_login';
    const existing = await this.getAccountByIgId(input.igUserId);
    if (existing) {
      this.db
        .prepare(
          `UPDATE accounts
           SET app_scoped_id = COALESCE(?, app_scoped_id),
               username = ?,
               account_type = COALESCE(?, account_type),
               auth_mode = ?,
               access_token_enc = ?,
               token_expires_at = ?,
               updated_at = ?
           WHERE id = ?`
        )
        .run(
          input.appScopedId ?? null,
          input.username,
          input.accountType ?? null,
          authMode,
          input.accessTokenEnc,
          input.tokenExpiresAt,
          now,
          existing.id
        );
      return { account: (await this.getAccountById(existing.id))!, isNew: false };
    }

    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO accounts (
           id, ig_user_id, app_scoped_id, username, account_type, auth_mode,
           access_token_enc, token_expires_at, is_active,
           default_reply_enabled, cooldown_seconds, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 10, ?, ?)`
      )
      .run(
        id,
        input.igUserId,
        input.appScopedId ?? null,
        input.username,
        input.accountType ?? null,
        authMode,
        input.accessTokenEnc,
        input.tokenExpiresAt,
        now,
        now
      );
    return { account: (await this.getAccountById(id))!, isNew: true };
  }

  async listAccounts(): Promise<AccountRecord[]> {
    return (this.db.prepare('SELECT * FROM accounts ORDER BY created_at DESC').all() as AccountRow[]).map(mapAccountRow);
  }

  async getAccountById(id: string): Promise<AccountRecord | null> {
    const row = this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined;
    return row ? mapAccountRow(row) : null;
  }

  async getAccountByIgId(igId: string): Promise<AccountRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE ig_user_id = ? OR app_scoped_id = ? LIMIT 1')
      .get(igId, igId) as AccountRow | undefined;
    return row ? mapAccountRow(row) : null;
  }

  async updateAccountSettings(id: string, input: UpdateAccountSettingsInput): Promise<AccountRecord | null> {
    const existing = await this.getAccountById(id);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE accounts SET is_active = ?, default_reply_enabled = ?, default_reply_text = ?, cooldown_seconds = ?, updated_at = ? WHERE id = ?`
      )
      .run(
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        input.defaultReplyEnabled !== undefined
          ? input.defaultReplyEnabled ? 1 : 0
          : existing.defaultReplyEnabled ? 1 : 0,
        input.defaultReplyText ?? existing.defaultReplyText,
        input.cooldownSeconds ?? existing.cooldownSeconds,
        Date.now(),
        id
      );
    return this.getAccountById(id);
  }

  async updateAccountToken(id: string, accessTokenEnc: string, tokenExpiresAt: number): Promise<void> {
    this.db
      .prepare('UPDATE accounts SET access_token_enc = ?, token_expires_at = ?, updated_at = ? WHERE id = ?')
      .run(accessTokenEnc, tokenExpiresAt, Date.now(), id);
  }

  async deleteAccount(id: string): Promise<boolean> {
    return Number(this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id).changes) > 0;
  }

  async listExpiringAccounts(withinMs: number, now = Date.now()): Promise<AccountRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM accounts WHERE is_active = 1 AND token_expires_at > ? AND token_expires_at <= ?')
      .all(now, now + withinMs) as AccountRow[];
    return rows.map(mapAccountRow);
  }

  async listRules(accountId: string): Promise<RuleRecord[]> {
    return (
      this.db
        .prepare('SELECT * FROM rules WHERE account_id = ? ORDER BY priority ASC, created_at ASC')
        .all(accountId) as RuleRow[]
    ).map(mapRuleRow);
  }

  async getRuleById(ruleId: string, accountId?: string): Promise<RuleRecord | null> {
    const row = accountId
      ? (this.db.prepare('SELECT * FROM rules WHERE id = ? AND account_id = ?').get(ruleId, accountId) as RuleRow | undefined)
      : (this.db.prepare('SELECT * FROM rules WHERE id = ?').get(ruleId) as RuleRow | undefined);
    return row ? mapRuleRow(row) : null;
  }

  async createRule(input: CreateRuleInput): Promise<RuleRecord> {
    const now = Date.now();
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO rules (
           id, account_id, name, match_type, keywords_json, reply_text,
           public_reply_text, channels_json, target_media_id, require_follow, follow_prompt_text, quick_replies_json, priority, case_sensitive, is_active, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.accountId,
        input.name,
        input.matchType,
        JSON.stringify(input.keywords),
        input.replyText,
        input.publicReplyText ?? null,
        JSON.stringify(normalizeChannels(input.channels)),
        input.targetMediaId ?? null,
        input.requireFollow ? 1 : 0,
        input.followPromptText ?? null,
        JSON.stringify(input.quickReplies ?? []),
        input.priority ?? 100,
        input.caseSensitive ? 1 : 0,
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : 1,
        now,
        now
      );
    return (await this.getRuleById(id))!;
  }

  async updateRule(ruleId: string, accountId: string, input: UpdateRuleInput): Promise<RuleRecord | null> {
    const existing = await this.getRuleById(ruleId, accountId);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE rules
         SET name = ?, match_type = ?, keywords_json = ?, reply_text = ?,
             public_reply_text = ?, channels_json = ?, target_media_id = ?, require_follow = ?, follow_prompt_text = ?, quick_replies_json = ?,
             priority = ?, case_sensitive = ?, is_active = ?, updated_at = ?
         WHERE id = ? AND account_id = ?`
      )
      .run(
        input.name ?? existing.name,
        input.matchType ?? existing.matchType,
        JSON.stringify(input.keywords ?? existing.keywords),
        input.replyText ?? existing.replyText,
        input.publicReplyText !== undefined ? input.publicReplyText : existing.publicReplyText,
        JSON.stringify(normalizeChannels(input.channels ?? existing.channels)),
        input.targetMediaId !== undefined ? input.targetMediaId : existing.targetMediaId,
        input.requireFollow !== undefined ? (input.requireFollow ? 1 : 0) : existing.requireFollow ? 1 : 0,
        input.followPromptText !== undefined ? input.followPromptText : existing.followPromptText,
        JSON.stringify(input.quickReplies ?? existing.quickReplies),
        input.priority ?? existing.priority,
        input.caseSensitive !== undefined ? (input.caseSensitive ? 1 : 0) : existing.caseSensitive ? 1 : 0,
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        Date.now(),
        ruleId,
        accountId
      );
    return this.getRuleById(ruleId, accountId);
  }

  async deleteRule(ruleId: string, accountId: string): Promise<boolean> {
    return Number(this.db.prepare('DELETE FROM rules WHERE id = ? AND account_id = ?').run(ruleId, accountId).changes) > 0;
  }

  async seedDefaultRulesIfEmpty(accountId: string): Promise<void> {
    if ((await this.listRules(accountId)).length > 0) return;
    await this.createRule(buildDefaultWelcomeRule(accountId));
    await this.createRule(buildDefaultPricingRule(accountId));
  }

  async markEventProcessedIfNew(eventKey: string, accountId: string): Promise<boolean> {
    const res = this.db
      .prepare('INSERT OR IGNORE INTO processed_events (event_key, account_id, created_at) VALUES (?, ?, ?)')
      .run(eventKey, accountId, Date.now());
    return Number(res.changes) > 0;
  }

  async pruneOldProcessedEvents(olderThanMs: number): Promise<number> {
    return Number(this.db.prepare('DELETE FROM processed_events WHERE created_at < ?').run(Date.now() - olderThanMs).changes);
  }

  async getSenderState(accountId: string, senderIgsid: string): Promise<SenderState | null> {
    const row = this.db
      .prepare('SELECT * FROM sender_cooldowns WHERE account_id = ? AND sender_igsid = ?')
      .get(accountId, senderIgsid) as SenderStateRow | undefined;
    if (!row) return null;
    return {
      accountId: row.account_id,
      senderIgsid: row.sender_igsid,
      lastUserMsgAt: Number(row.last_user_msg_at),
      lastAutoReplyAt: row.last_auto_reply_at !== null ? Number(row.last_auto_reply_at) : null,
      lastRuleId: row.last_rule_id,
    };
  }

  async recordUserMessage(accountId: string, senderIgsid: string, timestampMs: number): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO sender_cooldowns (account_id, sender_igsid, last_user_msg_at)
         VALUES (?, ?, ?)
         ON CONFLICT(account_id, sender_igsid)
         DO UPDATE SET last_user_msg_at = MAX(last_user_msg_at, excluded.last_user_msg_at)`
      )
      .run(accountId, senderIgsid, timestampMs);
  }

  async recordAutoReply(accountId: string, senderIgsid: string, timestampMs: number, ruleId: string | null): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO sender_cooldowns (account_id, sender_igsid, last_user_msg_at, last_auto_reply_at, last_rule_id)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(account_id, sender_igsid)
         DO UPDATE SET last_auto_reply_at = excluded.last_auto_reply_at, last_rule_id = excluded.last_rule_id`
      )
      .run(accountId, senderIgsid, timestampMs, timestampMs, ruleId);
  }

  async addMessageLog(input: AddMessageLogInput): Promise<MessageLogRecord> {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO message_logs (
           id, account_id, channel, sender_igsid, incoming_mid, incoming_text,
           matched_rule_id, matched_rule_name, reply_text, status, error_message, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.accountId,
        input.channel ?? 'ig_dm',
        input.senderIgsid,
        input.incomingMid ?? null,
        input.incomingText,
        input.matchedRuleId ?? null,
        input.matchedRuleName ?? null,
        input.replyText ?? null,
        input.status,
        input.errorMessage ?? null,
        now
      );
    return mapMessageLogRow(this.db.prepare('SELECT * FROM message_logs WHERE id = ?').get(id) as MessageLogRow);
  }

  async listMessageLogs(accountId: string, limit = 50): Promise<MessageLogRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    return (
      this.db
        .prepare('SELECT * FROM message_logs WHERE account_id = ? ORDER BY created_at DESC LIMIT ?')
        .all(accountId, safeLimit) as MessageLogRow[]
    ).map(mapMessageLogRow);
  }

  async deleteMessageLog(logId: string, accountId: string): Promise<boolean> {
    return (
      Number(
        this.db.prepare('DELETE FROM message_logs WHERE id = ? AND account_id = ?').run(logId, accountId).changes
      ) > 0
    );
  }

  async clearMessageLogs(accountId: string): Promise<number> {
    return Number(this.db.prepare('DELETE FROM message_logs WHERE account_id = ?').run(accountId).changes);
  }

  // YouTube (SQLite)
  async upsertYouTubeChannel(input: UpsertYouTubeChannelInput): Promise<{ channel: YouTubeChannelRecord; isNew: boolean }> {
    const now = Date.now();
    const existing = this.db
      .prepare('SELECT * FROM youtube_channels WHERE channel_id = ? LIMIT 1')
      .get(input.channelId) as YouTubeChannelRow | undefined;
    if (existing) {
      this.db
        .prepare(
          `UPDATE youtube_channels
           SET title = ?, handle = COALESCE(?, handle), access_token_enc = ?,
               refresh_token_enc = COALESCE(?, refresh_token_enc), token_expires_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          input.title,
          input.handle ?? null,
          input.accessTokenEnc,
          input.refreshTokenEnc ?? null,
          input.tokenExpiresAt,
          now,
          existing.id
        );
      return { channel: (await this.getYouTubeChannelById(existing.id))!, isNew: false };
    }
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO youtube_channels (id, channel_id, title, handle, access_token_enc, refresh_token_enc, token_expires_at, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(id, input.channelId, input.title, input.handle ?? null, input.accessTokenEnc, input.refreshTokenEnc ?? null, input.tokenExpiresAt, now, now);
    return { channel: (await this.getYouTubeChannelById(id))!, isNew: true };
  }

  async listYouTubeChannels(): Promise<YouTubeChannelRecord[]> {
    return (this.db.prepare('SELECT * FROM youtube_channels ORDER BY created_at DESC').all() as YouTubeChannelRow[]).map(mapYouTubeChannelRow);
  }

  async getYouTubeChannelById(id: string): Promise<YouTubeChannelRecord | null> {
    const row = this.db.prepare('SELECT * FROM youtube_channels WHERE id = ?').get(id) as YouTubeChannelRow | undefined;
    return row ? mapYouTubeChannelRow(row) : null;
  }

  async updateYouTubeChannelActive(id: string, isActive: boolean): Promise<YouTubeChannelRecord | null> {
    const existing = await this.getYouTubeChannelById(id);
    if (!existing) return null;
    this.db.prepare('UPDATE youtube_channels SET is_active = ?, updated_at = ? WHERE id = ?').run(isActive ? 1 : 0, Date.now(), id);
    return this.getYouTubeChannelById(id);
  }

  async updateYouTubeChannelToken(id: string, accessTokenEnc: string, tokenExpiresAt: number): Promise<void> {
    this.db.prepare('UPDATE youtube_channels SET access_token_enc = ?, token_expires_at = ?, updated_at = ? WHERE id = ?').run(accessTokenEnc, tokenExpiresAt, Date.now(), id);
  }

  async markYouTubeChannelPolled(id: string, timestampMs: number): Promise<void> {
    this.db.prepare('UPDATE youtube_channels SET last_polled_at = ?, updated_at = ? WHERE id = ?').run(timestampMs, Date.now(), id);
  }

  async deleteYouTubeChannel(id: string): Promise<boolean> {
    return Number(this.db.prepare('DELETE FROM youtube_channels WHERE id = ?').run(id).changes) > 0;
  }

  async listYouTubeRules(channelId: string): Promise<YouTubeRuleRecord[]> {
    return (
      this.db.prepare('SELECT * FROM youtube_rules WHERE channel_id = ? ORDER BY priority ASC, created_at ASC').all(channelId) as YouTubeRuleRow[]
    ).map(mapYouTubeRuleRow);
  }

  async getYouTubeRuleById(ruleId: string, channelId: string): Promise<YouTubeRuleRecord | null> {
    const row = this.db.prepare('SELECT * FROM youtube_rules WHERE id = ? AND channel_id = ?').get(ruleId, channelId) as YouTubeRuleRow | undefined;
    return row ? mapYouTubeRuleRow(row) : null;
  }

  async createYouTubeRule(input: CreateYouTubeRuleInput): Promise<YouTubeRuleRecord> {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO youtube_rules (id, channel_id, name, match_type, keywords_json, reply_text, target_video_id, priority, case_sensitive, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.channelId, input.name, input.matchType, JSON.stringify(input.keywords), input.replyText, input.targetVideoId ?? null, input.priority ?? 100, input.caseSensitive ? 1 : 0, input.isActive !== false ? 1 : 0, now, now);
    return (await this.getYouTubeRuleById(id, input.channelId))!;
  }

  async updateYouTubeRule(ruleId: string, channelId: string, input: UpdateYouTubeRuleInput): Promise<YouTubeRuleRecord | null> {
    const existing = await this.getYouTubeRuleById(ruleId, channelId);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE youtube_rules SET name = ?, match_type = ?, keywords_json = ?, reply_text = ?, target_video_id = ?, priority = ?, case_sensitive = ?, is_active = ?, updated_at = ? WHERE id = ? AND channel_id = ?`
      )
      .run(
        input.name ?? existing.name,
        input.matchType ?? existing.matchType,
        JSON.stringify(input.keywords ?? existing.keywords),
        input.replyText ?? existing.replyText,
        input.targetVideoId !== undefined ? input.targetVideoId : existing.targetVideoId,
        input.priority ?? existing.priority,
        input.caseSensitive !== undefined ? (input.caseSensitive ? 1 : 0) : existing.caseSensitive ? 1 : 0,
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        Date.now(),
        ruleId,
        channelId
      );
    return this.getYouTubeRuleById(ruleId, channelId);
  }

  async deleteYouTubeRule(ruleId: string, channelId: string): Promise<boolean> {
    return Number(this.db.prepare('DELETE FROM youtube_rules WHERE id = ? AND channel_id = ?').run(ruleId, channelId).changes) > 0;
  }

  async seedDefaultYouTubeRulesIfEmpty(channelId: string): Promise<void> {
    if ((await this.listYouTubeRules(channelId)).length > 0) return;
    await this.createYouTubeRule({
      channelId,
      name: 'Thanks & Link Reply',
      matchType: 'contains',
      keywords: ['link', 'tutorial', 'info'],
      replyText: 'Thanks for watching {{username}}! Check the pinned comment or video description for the link.',
      priority: 10,
      isActive: true,
    });
  }

  async addYouTubeLog(input: AddYouTubeLogInput): Promise<YouTubeLogRecord> {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO youtube_logs (id, channel_id, comment_id, video_id, author_name, incoming_text, matched_rule_id, matched_rule_name, reply_text, status, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.channelId, input.commentId, input.videoId ?? null, input.authorName, input.incomingText, input.matchedRuleId ?? null, input.matchedRuleName ?? null, input.replyText ?? null, input.status, input.errorMessage ?? null, now);
    return mapYouTubeLogRow(this.db.prepare('SELECT * FROM youtube_logs WHERE id = ?').get(id) as YouTubeLogRow);
  }

  async listYouTubeLogs(channelId: string, limit = 50): Promise<YouTubeLogRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    return (
      this.db.prepare('SELECT * FROM youtube_logs WHERE channel_id = ? ORDER BY created_at DESC LIMIT ?').all(channelId, safeLimit) as YouTubeLogRow[]
    ).map(mapYouTubeLogRow);
  }

  async deleteYouTubeLog(logId: string, channelId: string): Promise<boolean> {
    return (
      Number(
        this.db.prepare('DELETE FROM youtube_logs WHERE id = ? AND channel_id = ?').run(logId, channelId).changes
      ) > 0
    );
  }

  async clearYouTubeLogs(channelId: string): Promise<number> {
    return Number(this.db.prepare('DELETE FROM youtube_logs WHERE channel_id = ?').run(channelId).changes);
  }

  async getAnalytics(options: {
    accountIds: string[] | null;
    youtubeChannelIds: string[] | null;
    days?: number;
  }): Promise<AnalyticsSummary> {
    const days = options.days ?? 14;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const events: Array<{
      channel: MessageChannel;
      status: string;
      matchedRuleName: string | null;
      createdAt: number;
      senderKey?: string;
      senderLabel?: string;
      incomingText?: string;
      replyText?: string | null;
      errorMessage?: string | null;
    }> = [];

    const igRows = (this.db.prepare('SELECT account_id, channel, sender_igsid, incoming_text, reply_text, error_message, status, matched_rule_name, created_at FROM message_logs WHERE created_at >= ?').all(cutoff) as Array<{
      account_id: string;
      channel: string | null;
      sender_igsid: string;
      incoming_text: string;
      reply_text: string | null;
      error_message: string | null;
      status: string;
      matched_rule_name: string | null;
      created_at: number;
    }>).filter((r) => options.accountIds === null || options.accountIds.includes(r.account_id));

    for (const r of igRows) {
      const ch: MessageChannel = r.channel === 'ig_comment' || r.channel === 'ig_mention' ? r.channel : 'ig_dm';
      const masked = r.sender_igsid ? `User ··${r.sender_igsid.slice(-4)}` : 'User';
      events.push({
        channel: ch,
        status: r.status,
        matchedRuleName: r.matched_rule_name,
        createdAt: Number(r.created_at),
        senderKey: r.sender_igsid,
        senderLabel: masked,
        incomingText: r.incoming_text,
        replyText: r.reply_text,
        errorMessage: r.error_message,
      });
    }

    const ytRows = (this.db.prepare('SELECT channel_id, author_name, incoming_text, reply_text, error_message, status, matched_rule_name, created_at FROM youtube_logs WHERE created_at >= ?').all(cutoff) as Array<{
      channel_id: string;
      author_name: string;
      incoming_text: string;
      reply_text: string | null;
      error_message: string | null;
      status: string;
      matched_rule_name: string | null;
      created_at: number;
    }>).filter((r) => options.youtubeChannelIds === null || options.youtubeChannelIds.includes(r.channel_id));

    for (const r of ytRows) {
      events.push({
        channel: 'yt_comment',
        status: r.status,
        matchedRuleName: r.matched_rule_name,
        createdAt: Number(r.created_at),
        senderKey: r.author_name,
        senderLabel: r.author_name,
        incomingText: r.incoming_text,
        replyText: r.reply_text,
        errorMessage: r.error_message,
      });
    }

    return buildAnalyticsFromEvents(events, days);
  }
}

export class PostgresAutomationStore implements AutomationStore {
  private readonly pool: Pool;
  private initPromise: Promise<void> | null = null;

  constructor(databaseUrl: string) {
    const isLocal = databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1');
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 5,
      idleTimeoutMillis: 10_000,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
    });
  }

  async init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.migrate();
    }
    return this.initPromise;
  }

  private async migrate(): Promise<void> {
    await this.pool.query(`
      create table if not exists public.accounts (
        id text primary key,
        ig_user_id text not null unique,
        app_scoped_id text,
        username text not null,
        account_type text,
        auth_mode text not null default 'instagram_login',
        access_token_enc text not null,
        token_expires_at bigint not null,
        is_active integer not null default 1,
        default_reply_enabled integer not null default 0,
        default_reply_text text not null default 'Thanks for messaging us! Someone from our team will reply shortly.',
        cooldown_seconds integer not null default 10,
        created_at bigint not null,
        updated_at bigint not null
      );
      create index if not exists idx_accounts_app_scoped_id on public.accounts (app_scoped_id);

      create table if not exists public.rules (
        id text primary key,
        account_id text not null references public.accounts(id) on delete cascade,
        name text not null,
        match_type text not null,
        keywords_json text not null,
        reply_text text not null,
        public_reply_text text,
        channels_json text not null default '["dm"]',
        target_media_id text,
        require_follow integer not null default 0,
        follow_prompt_text text,
        quick_replies_json text,
        priority integer not null default 100,
        case_sensitive integer not null default 0,
        is_active integer not null default 1,
        created_at bigint not null,
        updated_at bigint not null
      );
      create index if not exists idx_rules_account_priority on public.rules (account_id, priority, created_at);

      create table if not exists public.processed_events (
        event_key text primary key,
        account_id text not null,
        created_at bigint not null
      );
      create index if not exists idx_processed_events_created_at on public.processed_events (created_at);

      create table if not exists public.sender_cooldowns (
        account_id text not null references public.accounts(id) on delete cascade,
        sender_igsid text not null,
        last_user_msg_at bigint not null,
        last_auto_reply_at bigint,
        last_rule_id text,
        primary key (account_id, sender_igsid)
      );

      create table if not exists public.message_logs (
        id text primary key,
        account_id text not null references public.accounts(id) on delete cascade,
        channel text not null default 'ig_dm',
        sender_igsid text not null,
        incoming_mid text,
        incoming_text text not null,
        matched_rule_id text,
        matched_rule_name text,
        reply_text text,
        status text not null,
        error_message text,
        created_at bigint not null
      );
      create index if not exists idx_message_logs_account_created on public.message_logs (account_id, created_at desc);

      create table if not exists public.youtube_channels (
        id text primary key,
        channel_id text not null unique,
        title text not null,
        handle text,
        access_token_enc text not null,
        refresh_token_enc text,
        token_expires_at bigint not null,
        is_active integer not null default 1,
        last_polled_at bigint,
        created_at bigint not null,
        updated_at bigint not null
      );

      create table if not exists public.youtube_rules (
        id text primary key,
        channel_id text not null references public.youtube_channels(id) on delete cascade,
        name text not null,
        match_type text not null,
        keywords_json text not null,
        reply_text text not null,
        target_video_id text,
        priority integer not null default 100,
        case_sensitive integer not null default 0,
        is_active integer not null default 1,
        created_at bigint not null,
        updated_at bigint not null
      );
      create index if not exists idx_youtube_rules_channel_priority on public.youtube_rules (channel_id, priority, created_at);

      create table if not exists public.youtube_logs (
        id text primary key,
        channel_id text not null references public.youtube_channels(id) on delete cascade,
        comment_id text not null,
        video_id text,
        author_name text not null,
        incoming_text text not null,
        matched_rule_id text,
        matched_rule_name text,
        reply_text text,
        status text not null,
        error_message text,
        created_at bigint not null
      );
      create index if not exists idx_youtube_logs_channel_created on public.youtube_logs (channel_id, created_at desc);

      alter table public.rules add column if not exists public_reply_text text;
      alter table public.rules add column if not exists channels_json text not null default '["dm"]';
      alter table public.rules add column if not exists target_media_id text;
      alter table public.rules add column if not exists require_follow integer not null default 0;
      alter table public.rules add column if not exists follow_prompt_text text;
      alter table public.youtube_rules add column if not exists target_video_id text;
      alter table public.message_logs add column if not exists channel text not null default 'ig_dm';

      alter table public.accounts enable row level security;
      alter table public.rules enable row level security;
      alter table public.processed_events enable row level security;
      alter table public.sender_cooldowns enable row level security;
      alter table public.message_logs enable row level security;
      alter table public.youtube_channels enable row level security;
      alter table public.youtube_rules enable row level security;
      alter table public.youtube_logs enable row level security;
    `);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async upsertAccount(input: UpsertAccountInput): Promise<{ account: AccountRecord; isNew: boolean }> {
    const now = Date.now();
    const authMode = input.authMode ?? 'instagram_login';
    const existing = await this.getAccountByIgId(input.igUserId);
    if (existing) {
      await this.pool.query(
        `update public.accounts
         set app_scoped_id = coalesce($1, app_scoped_id), username = $2, account_type = coalesce($3, account_type),
             auth_mode = $4, access_token_enc = $5, token_expires_at = $6, updated_at = $7
         where id = $8`,
        [input.appScopedId ?? null, input.username, input.accountType ?? null, authMode, input.accessTokenEnc, input.tokenExpiresAt, now, existing.id]
      );
      return { account: (await this.getAccountById(existing.id))!, isNew: false };
    }
    const id = crypto.randomUUID();
    await this.pool.query(
      `insert into public.accounts (id, ig_user_id, app_scoped_id, username, account_type, auth_mode, access_token_enc, token_expires_at, is_active, default_reply_enabled, cooldown_seconds, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 1, 0, 10, $9, $10)`,
      [id, input.igUserId, input.appScopedId ?? null, input.username, input.accountType ?? null, authMode, input.accessTokenEnc, input.tokenExpiresAt, now, now]
    );
    return { account: (await this.getAccountById(id))!, isNew: true };
  }

  async listAccounts(): Promise<AccountRecord[]> {
    return (await this.pool.query<AccountRow>('select * from public.accounts order by created_at desc')).rows.map(mapAccountRow);
  }

  async getAccountById(id: string): Promise<AccountRecord | null> {
    const res = await this.pool.query<AccountRow>('select * from public.accounts where id = $1', [id]);
    return res.rows[0] ? mapAccountRow(res.rows[0]) : null;
  }

  async getAccountByIgId(igId: string): Promise<AccountRecord | null> {
    const res = await this.pool.query<AccountRow>('select * from public.accounts where ig_user_id = $1 or app_scoped_id = $2 limit 1', [igId, igId]);
    return res.rows[0] ? mapAccountRow(res.rows[0]) : null;
  }

  async updateAccountSettings(id: string, input: UpdateAccountSettingsInput): Promise<AccountRecord | null> {
    const existing = await this.getAccountById(id);
    if (!existing) return null;
    await this.pool.query(
      `update public.accounts set is_active = $1, default_reply_enabled = $2, default_reply_text = $3, cooldown_seconds = $4, updated_at = $5 where id = $6`,
      [
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        input.defaultReplyEnabled !== undefined ? (input.defaultReplyEnabled ? 1 : 0) : existing.defaultReplyEnabled ? 1 : 0,
        input.defaultReplyText ?? existing.defaultReplyText,
        input.cooldownSeconds ?? existing.cooldownSeconds,
        Date.now(),
        id,
      ]
    );
    return this.getAccountById(id);
  }

  async updateAccountToken(id: string, accessTokenEnc: string, tokenExpiresAt: number): Promise<void> {
    await this.pool.query('update public.accounts set access_token_enc = $1, token_expires_at = $2, updated_at = $3 where id = $4', [accessTokenEnc, tokenExpiresAt, Date.now(), id]);
  }

  async deleteAccount(id: string): Promise<boolean> {
    return ((await this.pool.query('delete from public.accounts where id = $1', [id])).rowCount ?? 0) > 0;
  }

  async listExpiringAccounts(withinMs: number, now = Date.now()): Promise<AccountRecord[]> {
    const res = await this.pool.query<AccountRow>('select * from public.accounts where is_active = 1 and token_expires_at > $1 and token_expires_at <= $2', [now, now + withinMs]);
    return res.rows.map(mapAccountRow);
  }

  async listRules(accountId: string): Promise<RuleRecord[]> {
    const res = await this.pool.query<RuleRow>('select * from public.rules where account_id = $1 order by priority asc, created_at asc', [accountId]);
    return res.rows.map(mapRuleRow);
  }

  async getRuleById(ruleId: string, accountId?: string): Promise<RuleRecord | null> {
    const res = accountId
      ? await this.pool.query<RuleRow>('select * from public.rules where id = $1 and account_id = $2', [ruleId, accountId])
      : await this.pool.query<RuleRow>('select * from public.rules where id = $1', [ruleId]);
    return res.rows[0] ? mapRuleRow(res.rows[0]) : null;
  }

  async createRule(input: CreateRuleInput): Promise<RuleRecord> {
    const now = Date.now();
    const id = crypto.randomUUID();
    await this.pool.query(
      `insert into public.rules (id, account_id, name, match_type, keywords_json, reply_text, public_reply_text, channels_json, target_media_id, require_follow, follow_prompt_text, quick_replies_json, priority, case_sensitive, is_active, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
      [
        id,
        input.accountId,
        input.name,
        input.matchType,
        JSON.stringify(input.keywords),
        input.replyText,
        input.publicReplyText ?? null,
        JSON.stringify(normalizeChannels(input.channels)),
        input.targetMediaId ?? null,
        input.requireFollow ? 1 : 0,
        input.followPromptText ?? null,
        JSON.stringify(input.quickReplies ?? []),
        input.priority ?? 100,
        input.caseSensitive ? 1 : 0,
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : 1,
        now,
        now,
      ]
    );
    return (await this.getRuleById(id))!;
  }

  async updateRule(ruleId: string, accountId: string, input: UpdateRuleInput): Promise<RuleRecord | null> {
    const existing = await this.getRuleById(ruleId, accountId);
    if (!existing) return null;
    await this.pool.query(
      `update public.rules
       set name = $1, match_type = $2, keywords_json = $3, reply_text = $4, public_reply_text = $5,
           channels_json = $6, target_media_id = $7, require_follow = $8, follow_prompt_text = $9, quick_replies_json = $10, priority = $11, case_sensitive = $12, is_active = $13, updated_at = $14
       where id = $15 and account_id = $16`,
      [
        input.name ?? existing.name,
        input.matchType ?? existing.matchType,
        JSON.stringify(input.keywords ?? existing.keywords),
        input.replyText ?? existing.replyText,
        input.publicReplyText !== undefined ? input.publicReplyText : existing.publicReplyText,
        JSON.stringify(normalizeChannels(input.channels ?? existing.channels)),
        input.targetMediaId !== undefined ? input.targetMediaId : existing.targetMediaId,
        input.requireFollow !== undefined ? (input.requireFollow ? 1 : 0) : existing.requireFollow ? 1 : 0,
        input.followPromptText !== undefined ? input.followPromptText : existing.followPromptText,
        JSON.stringify(input.quickReplies ?? existing.quickReplies),
        input.priority ?? existing.priority,
        input.caseSensitive !== undefined ? (input.caseSensitive ? 1 : 0) : existing.caseSensitive ? 1 : 0,
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        Date.now(),
        ruleId,
        accountId,
      ]
    );
    return this.getRuleById(ruleId, accountId);
  }

  async deleteRule(ruleId: string, accountId: string): Promise<boolean> {
    return ((await this.pool.query('delete from public.rules where id = $1 and account_id = $2', [ruleId, accountId])).rowCount ?? 0) > 0;
  }

  async seedDefaultRulesIfEmpty(accountId: string): Promise<void> {
    if ((await this.listRules(accountId)).length > 0) return;
    await this.createRule(buildDefaultWelcomeRule(accountId));
    await this.createRule(buildDefaultPricingRule(accountId));
  }

  async markEventProcessedIfNew(eventKey: string, accountId: string): Promise<boolean> {
    const res = await this.pool.query(
      'insert into public.processed_events (event_key, account_id, created_at) values ($1, $2, $3) on conflict (event_key) do nothing',
      [eventKey, accountId, Date.now()]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async pruneOldProcessedEvents(olderThanMs: number): Promise<number> {
    return (await this.pool.query('delete from public.processed_events where created_at < $1', [Date.now() - olderThanMs])).rowCount ?? 0;
  }

  async getSenderState(accountId: string, senderIgsid: string): Promise<SenderState | null> {
    const res = await this.pool.query<SenderStateRow>('select * from public.sender_cooldowns where account_id = $1 and sender_igsid = $2', [accountId, senderIgsid]);
    const row = res.rows[0];
    if (!row) return null;
    return {
      accountId: row.account_id,
      senderIgsid: row.sender_igsid,
      lastUserMsgAt: Number(row.last_user_msg_at),
      lastAutoReplyAt: row.last_auto_reply_at !== null ? Number(row.last_auto_reply_at) : null,
      lastRuleId: row.last_rule_id,
    };
  }

  async recordUserMessage(accountId: string, senderIgsid: string, timestampMs: number): Promise<void> {
    await this.pool.query(
      `insert into public.sender_cooldowns (account_id, sender_igsid, last_user_msg_at)
       values ($1, $2, $3)
       on conflict (account_id, sender_igsid)
       do update set last_user_msg_at = greatest(public.sender_cooldowns.last_user_msg_at, excluded.last_user_msg_at)`,
      [accountId, senderIgsid, timestampMs]
    );
  }

  async recordAutoReply(accountId: string, senderIgsid: string, timestampMs: number, ruleId: string | null): Promise<void> {
    await this.pool.query(
      `insert into public.sender_cooldowns (account_id, sender_igsid, last_user_msg_at, last_auto_reply_at, last_rule_id)
       values ($1, $2, $3, $4, $5)
       on conflict (account_id, sender_igsid)
       do update set last_auto_reply_at = excluded.last_auto_reply_at, last_rule_id = excluded.last_rule_id`,
      [accountId, senderIgsid, timestampMs, timestampMs, ruleId]
    );
  }

  async addMessageLog(input: AddMessageLogInput): Promise<MessageLogRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query<MessageLogRow>(
      `insert into public.message_logs (id, account_id, channel, sender_igsid, incoming_mid, incoming_text, matched_rule_id, matched_rule_name, reply_text, status, error_message, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning *`,
      [id, input.accountId, input.channel ?? 'ig_dm', input.senderIgsid, input.incomingMid ?? null, input.incomingText, input.matchedRuleId ?? null, input.matchedRuleName ?? null, input.replyText ?? null, input.status, input.errorMessage ?? null, Date.now()]
    );
    return mapMessageLogRow(res.rows[0]);
  }

  async listMessageLogs(accountId: string, limit = 50): Promise<MessageLogRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const res = await this.pool.query<MessageLogRow>('select * from public.message_logs where account_id = $1 order by created_at desc limit $2', [accountId, safeLimit]);
    return res.rows.map(mapMessageLogRow);
  }

  async deleteMessageLog(logId: string, accountId: string): Promise<boolean> {
    const res = await this.pool.query('delete from public.message_logs where id = $1 and account_id = $2', [logId, accountId]);
    return (res.rowCount ?? 0) > 0;
  }

  async clearMessageLogs(accountId: string): Promise<number> {
    const res = await this.pool.query('delete from public.message_logs where account_id = $1', [accountId]);
    return res.rowCount ?? 0;
  }

  // YouTube (Postgres)
  async upsertYouTubeChannel(input: UpsertYouTubeChannelInput): Promise<{ channel: YouTubeChannelRecord; isNew: boolean }> {
    const now = Date.now();
    const existing = await this.pool.query<YouTubeChannelRow>('select * from public.youtube_channels where channel_id = $1 limit 1', [input.channelId]);
    if (existing.rows[0]) {
      await this.pool.query(
        `update public.youtube_channels
         set title = $1, handle = coalesce($2, handle), access_token_enc = $3,
             refresh_token_enc = coalesce($4, refresh_token_enc), token_expires_at = $5, updated_at = $6
         where id = $7`,
        [input.title, input.handle ?? null, input.accessTokenEnc, input.refreshTokenEnc ?? null, input.tokenExpiresAt, now, existing.rows[0].id]
      );
      return { channel: (await this.getYouTubeChannelById(existing.rows[0].id))!, isNew: false };
    }
    const id = crypto.randomUUID();
    await this.pool.query(
      `insert into public.youtube_channels (id, channel_id, title, handle, access_token_enc, refresh_token_enc, token_expires_at, is_active, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9)`,
      [id, input.channelId, input.title, input.handle ?? null, input.accessTokenEnc, input.refreshTokenEnc ?? null, input.tokenExpiresAt, now, now]
    );
    return { channel: (await this.getYouTubeChannelById(id))!, isNew: true };
  }

  async listYouTubeChannels(): Promise<YouTubeChannelRecord[]> {
    return (await this.pool.query<YouTubeChannelRow>('select * from public.youtube_channels order by created_at desc')).rows.map(mapYouTubeChannelRow);
  }

  async getYouTubeChannelById(id: string): Promise<YouTubeChannelRecord | null> {
    const res = await this.pool.query<YouTubeChannelRow>('select * from public.youtube_channels where id = $1', [id]);
    return res.rows[0] ? mapYouTubeChannelRow(res.rows[0]) : null;
  }

  async updateYouTubeChannelActive(id: string, isActive: boolean): Promise<YouTubeChannelRecord | null> {
    const existing = await this.getYouTubeChannelById(id);
    if (!existing) return null;
    await this.pool.query('update public.youtube_channels set is_active = $1, updated_at = $2 where id = $3', [isActive ? 1 : 0, Date.now(), id]);
    return this.getYouTubeChannelById(id);
  }

  async updateYouTubeChannelToken(id: string, accessTokenEnc: string, tokenExpiresAt: number): Promise<void> {
    await this.pool.query('update public.youtube_channels set access_token_enc = $1, token_expires_at = $2, updated_at = $3 where id = $4', [accessTokenEnc, tokenExpiresAt, Date.now(), id]);
  }

  async markYouTubeChannelPolled(id: string, timestampMs: number): Promise<void> {
    await this.pool.query('update public.youtube_channels set last_polled_at = $1, updated_at = $2 where id = $3', [timestampMs, Date.now(), id]);
  }

  async deleteYouTubeChannel(id: string): Promise<boolean> {
    return ((await this.pool.query('delete from public.youtube_channels where id = $1', [id])).rowCount ?? 0) > 0;
  }

  async listYouTubeRules(channelId: string): Promise<YouTubeRuleRecord[]> {
    return (await this.pool.query<YouTubeRuleRow>('select * from public.youtube_rules where channel_id = $1 order by priority asc, created_at asc', [channelId])).rows.map(mapYouTubeRuleRow);
  }

  async getYouTubeRuleById(ruleId: string, channelId: string): Promise<YouTubeRuleRecord | null> {
    const res = await this.pool.query<YouTubeRuleRow>('select * from public.youtube_rules where id = $1 and channel_id = $2', [ruleId, channelId]);
    return res.rows[0] ? mapYouTubeRuleRow(res.rows[0]) : null;
  }

  async createYouTubeRule(input: CreateYouTubeRuleInput): Promise<YouTubeRuleRecord> {
    const id = crypto.randomUUID();
    const now = Date.now();
    await this.pool.query(
      `insert into public.youtube_rules (id, channel_id, name, match_type, keywords_json, reply_text, target_video_id, priority, case_sensitive, is_active, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [id, input.channelId, input.name, input.matchType, JSON.stringify(input.keywords), input.replyText, input.targetVideoId ?? null, input.priority ?? 100, input.caseSensitive ? 1 : 0, input.isActive !== false ? 1 : 0, now, now]
    );
    return (await this.getYouTubeRuleById(id, input.channelId))!;
  }

  async updateYouTubeRule(ruleId: string, channelId: string, input: UpdateYouTubeRuleInput): Promise<YouTubeRuleRecord | null> {
    const existing = await this.getYouTubeRuleById(ruleId, channelId);
    if (!existing) return null;
    await this.pool.query(
      `update public.youtube_rules set name = $1, match_type = $2, keywords_json = $3, reply_text = $4, target_video_id = $5, priority = $6, case_sensitive = $7, is_active = $8, updated_at = $9 where id = $10 and channel_id = $11`,
      [
        input.name ?? existing.name,
        input.matchType ?? existing.matchType,
        JSON.stringify(input.keywords ?? existing.keywords),
        input.replyText ?? existing.replyText,
        input.targetVideoId !== undefined ? input.targetVideoId : existing.targetVideoId,
        input.priority ?? existing.priority,
        input.caseSensitive !== undefined ? (input.caseSensitive ? 1 : 0) : existing.caseSensitive ? 1 : 0,
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        Date.now(),
        ruleId,
        channelId,
      ]
    );
    return this.getYouTubeRuleById(ruleId, channelId);
  }

  async deleteYouTubeRule(ruleId: string, channelId: string): Promise<boolean> {
    return ((await this.pool.query('delete from public.youtube_rules where id = $1 and channel_id = $2', [ruleId, channelId])).rowCount ?? 0) > 0;
  }

  async seedDefaultYouTubeRulesIfEmpty(channelId: string): Promise<void> {
    if ((await this.listYouTubeRules(channelId)).length > 0) return;
    await this.createYouTubeRule({
      channelId,
      name: 'Thanks & Link Reply',
      matchType: 'contains',
      keywords: ['link', 'tutorial', 'info'],
      replyText: 'Thanks for watching {{username}}! Check the pinned comment or video description for the link.',
      priority: 10,
      isActive: true,
    });
  }

  async addYouTubeLog(input: AddYouTubeLogInput): Promise<YouTubeLogRecord> {
    const id = crypto.randomUUID();
    const res = await this.pool.query<YouTubeLogRow>(
      `insert into public.youtube_logs (id, channel_id, comment_id, video_id, author_name, incoming_text, matched_rule_id, matched_rule_name, reply_text, status, error_message, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning *`,
      [id, input.channelId, input.commentId, input.videoId ?? null, input.authorName, input.incomingText, input.matchedRuleId ?? null, input.matchedRuleName ?? null, input.replyText ?? null, input.status, input.errorMessage ?? null, Date.now()]
    );
    return mapYouTubeLogRow(res.rows[0]);
  }

  async listYouTubeLogs(channelId: string, limit = 50): Promise<YouTubeLogRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const res = await this.pool.query<YouTubeLogRow>('select * from public.youtube_logs where channel_id = $1 order by created_at desc limit $2', [channelId, safeLimit]);
    return res.rows.map(mapYouTubeLogRow);
  }

  async deleteYouTubeLog(logId: string, channelId: string): Promise<boolean> {
    const res = await this.pool.query('delete from public.youtube_logs where id = $1 and channel_id = $2', [logId, channelId]);
    return (res.rowCount ?? 0) > 0;
  }

  async clearYouTubeLogs(channelId: string): Promise<number> {
    const res = await this.pool.query('delete from public.youtube_logs where channel_id = $1', [channelId]);
    return res.rowCount ?? 0;
  }

  async getAnalytics(options: {
    accountIds: string[] | null;
    youtubeChannelIds: string[] | null;
    days?: number;
  }): Promise<AnalyticsSummary> {
    const days = options.days ?? 14;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const events: Array<{
      channel: MessageChannel;
      status: string;
      matchedRuleName: string | null;
      createdAt: number;
      senderKey?: string;
      senderLabel?: string;
      incomingText?: string;
      replyText?: string | null;
      errorMessage?: string | null;
    }> = [];

    const igRes = await this.pool.query<{
      account_id: string;
      channel: string | null;
      sender_igsid: string;
      incoming_text: string;
      reply_text: string | null;
      error_message: string | null;
      status: string;
      matched_rule_name: string | null;
      created_at: string | number;
    }>(
      'select account_id, channel, sender_igsid, incoming_text, reply_text, error_message, status, matched_rule_name, created_at from public.message_logs where created_at >= $1',
      [cutoff]
    );
    for (const r of igRes.rows) {
      if (options.accountIds !== null && !options.accountIds.includes(r.account_id)) continue;
      const ch: MessageChannel = r.channel === 'ig_comment' || r.channel === 'ig_mention' ? r.channel : 'ig_dm';
      const masked = r.sender_igsid ? `User ··${r.sender_igsid.slice(-4)}` : 'User';
      events.push({
        channel: ch,
        status: r.status,
        matchedRuleName: r.matched_rule_name,
        createdAt: Number(r.created_at),
        senderKey: r.sender_igsid,
        senderLabel: masked,
        incomingText: r.incoming_text,
        replyText: r.reply_text,
        errorMessage: r.error_message,
      });
    }

    const ytRes = await this.pool.query<{
      channel_id: string;
      author_name: string;
      incoming_text: string;
      reply_text: string | null;
      error_message: string | null;
      status: string;
      matched_rule_name: string | null;
      created_at: string | number;
    }>(
      'select channel_id, author_name, incoming_text, reply_text, error_message, status, matched_rule_name, created_at from public.youtube_logs where created_at >= $1',
      [cutoff]
    );
    for (const r of ytRes.rows) {
      if (options.youtubeChannelIds !== null && !options.youtubeChannelIds.includes(r.channel_id)) continue;
      events.push({
        channel: 'yt_comment',
        status: r.status,
        matchedRuleName: r.matched_rule_name,
        createdAt: Number(r.created_at),
        senderKey: r.author_name,
        senderLabel: r.author_name,
        incomingText: r.incoming_text,
        replyText: r.reply_text,
        errorMessage: r.error_message,
      });
    }

    return buildAnalyticsFromEvents(events, days);
  }
}

export class MissingDatabaseUrlErrorStore implements AutomationStore {
  private readonly message =
    'DATABASE_URL is not set. Add your Supabase Postgres connection string as DATABASE_URL in Vercel → Settings → Environment Variables, then redeploy.';
  private fail(): never { throw new Error(this.message); }
  async init(): Promise<void> { this.fail(); }
  async close(): Promise<void> {}
  async upsertAccount(): Promise<{ account: AccountRecord; isNew: boolean }> { this.fail(); }
  async listAccounts(): Promise<AccountRecord[]> { this.fail(); }
  async getAccountById(): Promise<AccountRecord | null> { this.fail(); }
  async getAccountByIgId(): Promise<AccountRecord | null> { this.fail(); }
  async updateAccountSettings(): Promise<AccountRecord | null> { this.fail(); }
  async updateAccountToken(): Promise<void> { this.fail(); }
  async deleteAccount(): Promise<boolean> { this.fail(); }
  async listExpiringAccounts(): Promise<AccountRecord[]> { this.fail(); }
  async listRules(): Promise<RuleRecord[]> { this.fail(); }
  async getRuleById(): Promise<RuleRecord | null> { this.fail(); }
  async createRule(): Promise<RuleRecord> { this.fail(); }
  async updateRule(): Promise<RuleRecord | null> { this.fail(); }
  async deleteRule(): Promise<boolean> { this.fail(); }
  async seedDefaultRulesIfEmpty(): Promise<void> { this.fail(); }
  async markEventProcessedIfNew(): Promise<boolean> { this.fail(); }
  async pruneOldProcessedEvents(): Promise<number> { this.fail(); }
  async getSenderState(): Promise<SenderState | null> { this.fail(); }
  async recordUserMessage(): Promise<void> { this.fail(); }
  async recordAutoReply(): Promise<void> { this.fail(); }
  async addMessageLog(): Promise<MessageLogRecord> { this.fail(); }
  async listMessageLogs(): Promise<MessageLogRecord[]> { this.fail(); }
  async deleteMessageLog(): Promise<boolean> { this.fail(); }
  async clearMessageLogs(): Promise<number> { this.fail(); }
  async upsertYouTubeChannel(): Promise<{ channel: YouTubeChannelRecord; isNew: boolean }> { this.fail(); }
  async listYouTubeChannels(): Promise<YouTubeChannelRecord[]> { this.fail(); }
  async getYouTubeChannelById(): Promise<YouTubeChannelRecord | null> { this.fail(); }
  async updateYouTubeChannelActive(): Promise<YouTubeChannelRecord | null> { this.fail(); }
  async updateYouTubeChannelToken(): Promise<void> { this.fail(); }
  async markYouTubeChannelPolled(): Promise<void> { this.fail(); }
  async deleteYouTubeChannel(): Promise<boolean> { this.fail(); }
  async listYouTubeRules(): Promise<YouTubeRuleRecord[]> { this.fail(); }
  async getYouTubeRuleById(): Promise<YouTubeRuleRecord | null> { this.fail(); }
  async createYouTubeRule(): Promise<YouTubeRuleRecord> { this.fail(); }
  async updateYouTubeRule(): Promise<YouTubeRuleRecord | null> { this.fail(); }
  async deleteYouTubeRule(): Promise<boolean> { this.fail(); }
  async seedDefaultYouTubeRulesIfEmpty(): Promise<void> { this.fail(); }
  async addYouTubeLog(): Promise<YouTubeLogRecord> { this.fail(); }
  async listYouTubeLogs(): Promise<YouTubeLogRecord[]> { this.fail(); }
  async deleteYouTubeLog(): Promise<boolean> { this.fail(); }
  async clearYouTubeLogs(): Promise<number> { this.fail(); }
  async getAnalytics(): Promise<AnalyticsSummary> { this.fail(); }
}

export function createStore(options: { databaseUrl?: string; databasePath?: string }): AutomationStore {
  if (options.databaseUrl && options.databaseUrl.trim()) {
    return new PostgresAutomationStore(options.databaseUrl.trim());
  }
  if (process.env.VERCEL === '1') {
    return new MissingDatabaseUrlErrorStore();
  }
  return new SqliteAutomationStore(options.databasePath || './data/ig-automation.db');
}
