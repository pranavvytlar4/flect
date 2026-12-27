import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import type {
  AccountRecord,
  AuthMode,
  MessageLogRecord,
  MessageLogStatus,
  PublicAccount,
  QuickReplyOption,
  RuleMatchType,
  RuleRecord,
  SenderState,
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
  senderIgsid: string;
  incomingMid?: string | null;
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

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapRuleRow(row: RuleRow): RuleRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    matchType: row.match_type as RuleMatchType,
    keywords: safeParseJson<string[]>(row.keywords_json, []),
    replyText: row.reply_text,
    quickReplies: safeParseJson<QuickReplyOption[]>(row.quick_replies_json, []),
    priority: Number(row.priority),
    caseSensitive: Number(row.case_sensitive) === 1,
    isActive: Number(row.is_active) === 1,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapMessageLogRow(row: MessageLogRow): MessageLogRecord {
  return {
    id: row.id,
    accountId: row.account_id,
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

function buildDefaultWelcomeRule(accountId: string): CreateRuleInput {
  return {
    accountId,
    name: 'Welcome & Help Menu',
    matchType: 'exact',
    keywords: ['hi', 'hello', 'hey', 'help', 'menu', 'start'],
    replyText:
      'Hi! Thanks for messaging @{{username}}. Tap an option below or type "pricing" or "support" to get quick info.',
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
    priority: 20,
    caseSensitive: false,
    isActive: false,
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
    // Lazy-load node:sqlite so Vercel/Postgres deployments never require it.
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

  async init(): Promise<void> {
    // Migration runs synchronously in constructor for SQLite.
  }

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
    `);

    const cols = this.db.prepare("PRAGMA table_info('accounts')").all() as Array<{ name: string }>;
    if (!cols.some((col) => col.name === 'auth_mode')) {
      this.db.exec("ALTER TABLE accounts ADD COLUMN auth_mode TEXT NOT NULL DEFAULT 'instagram_login'");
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
    const rows = this.db
      .prepare('SELECT * FROM accounts ORDER BY created_at DESC')
      .all() as AccountRow[];
    return rows.map(mapAccountRow);
  }

  async getAccountById(id: string): Promise<AccountRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE id = ?')
      .get(id) as AccountRow | undefined;
    return row ? mapAccountRow(row) : null;
  }

  async getAccountByIgId(igId: string): Promise<AccountRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE ig_user_id = ? OR app_scoped_id = ? LIMIT 1')
      .get(igId, igId) as AccountRow | undefined;
    return row ? mapAccountRow(row) : null;
  }

  async updateAccountSettings(
    id: string,
    input: UpdateAccountSettingsInput
  ): Promise<AccountRecord | null> {
    const existing = await this.getAccountById(id);
    if (!existing) return null;

    const now = Date.now();
    this.db
      .prepare(
        `UPDATE accounts
         SET is_active = ?,
             default_reply_enabled = ?,
             default_reply_text = ?,
             cooldown_seconds = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        input.defaultReplyEnabled !== undefined
          ? input.defaultReplyEnabled
            ? 1
            : 0
          : existing.defaultReplyEnabled
            ? 1
            : 0,
        input.defaultReplyText ?? existing.defaultReplyText,
        input.cooldownSeconds ?? existing.cooldownSeconds,
        now,
        id
      );

    return this.getAccountById(id);
  }

  async updateAccountToken(id: string, accessTokenEnc: string, tokenExpiresAt: number): Promise<void> {
    this.db
      .prepare(
        `UPDATE accounts SET access_token_enc = ?, token_expires_at = ?, updated_at = ? WHERE id = ?`
      )
      .run(accessTokenEnc, tokenExpiresAt, Date.now(), id);
  }

  async deleteAccount(id: string): Promise<boolean> {
    const res = this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  async listExpiringAccounts(withinMs: number, now = Date.now()): Promise<AccountRecord[]> {
    const cutoff = now + withinMs;
    const rows = this.db
      .prepare(
        'SELECT * FROM accounts WHERE is_active = 1 AND token_expires_at > ? AND token_expires_at <= ?'
      )
      .all(now, cutoff) as AccountRow[];
    return rows.map(mapAccountRow);
  }

  async listRules(accountId: string): Promise<RuleRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM rules WHERE account_id = ? ORDER BY priority ASC, created_at ASC')
      .all(accountId) as RuleRow[];
    return rows.map(mapRuleRow);
  }

  async getRuleById(ruleId: string, accountId?: string): Promise<RuleRecord | null> {
    const row = accountId
      ? (this.db
          .prepare('SELECT * FROM rules WHERE id = ? AND account_id = ?')
          .get(ruleId, accountId) as RuleRow | undefined)
      : (this.db
          .prepare('SELECT * FROM rules WHERE id = ?')
          .get(ruleId) as RuleRow | undefined);
    return row ? mapRuleRow(row) : null;
  }

  async createRule(input: CreateRuleInput): Promise<RuleRecord> {
    const now = Date.now();
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO rules (
           id, account_id, name, match_type, keywords_json, reply_text,
           quick_replies_json, priority, case_sensitive, is_active, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.accountId,
        input.name,
        input.matchType,
        JSON.stringify(input.keywords),
        input.replyText,
        JSON.stringify(input.quickReplies ?? []),
        input.priority ?? 100,
        input.caseSensitive ? 1 : 0,
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : 1,
        now,
        now
      );
    return (await this.getRuleById(id))!;
  }

  async updateRule(
    ruleId: string,
    accountId: string,
    input: UpdateRuleInput
  ): Promise<RuleRecord | null> {
    const existing = await this.getRuleById(ruleId, accountId);
    if (!existing) return null;

    const now = Date.now();
    this.db
      .prepare(
        `UPDATE rules
         SET name = ?,
             match_type = ?,
             keywords_json = ?,
             reply_text = ?,
             quick_replies_json = ?,
             priority = ?,
             case_sensitive = ?,
             is_active = ?,
             updated_at = ?
         WHERE id = ? AND account_id = ?`
      )
      .run(
        input.name ?? existing.name,
        input.matchType ?? existing.matchType,
        JSON.stringify(input.keywords ?? existing.keywords),
        input.replyText ?? existing.replyText,
        JSON.stringify(input.quickReplies ?? existing.quickReplies),
        input.priority ?? existing.priority,
        input.caseSensitive !== undefined
          ? input.caseSensitive
            ? 1
            : 0
          : existing.caseSensitive
            ? 1
            : 0,
        input.isActive !== undefined
          ? input.isActive
            ? 1
            : 0
          : existing.isActive
            ? 1
            : 0,
        now,
        ruleId,
        accountId
      );

    return this.getRuleById(ruleId, accountId);
  }

  async deleteRule(ruleId: string, accountId: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM rules WHERE id = ? AND account_id = ?')
      .run(ruleId, accountId);
    return Number(res.changes) > 0;
  }

  async seedDefaultRulesIfEmpty(accountId: string): Promise<void> {
    const existing = await this.listRules(accountId);
    if (existing.length > 0) return;
    await this.createRule(buildDefaultWelcomeRule(accountId));
    await this.createRule(buildDefaultPricingRule(accountId));
  }

  async markEventProcessedIfNew(eventKey: string, accountId: string): Promise<boolean> {
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO processed_events (event_key, account_id, created_at)
         VALUES (?, ?, ?)`
      )
      .run(eventKey, accountId, Date.now());
    return Number(res.changes) > 0;
  }

  async pruneOldProcessedEvents(olderThanMs: number): Promise<number> {
    const cutoff = Date.now() - olderThanMs;
    const res = this.db
      .prepare('DELETE FROM processed_events WHERE created_at < ?')
      .run(cutoff);
    return Number(res.changes);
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

  async recordAutoReply(
    accountId: string,
    senderIgsid: string,
    timestampMs: number,
    ruleId: string | null
  ): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO sender_cooldowns (
           account_id, sender_igsid, last_user_msg_at, last_auto_reply_at, last_rule_id
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(account_id, sender_igsid)
         DO UPDATE SET last_auto_reply_at = excluded.last_auto_reply_at,
                       last_rule_id = excluded.last_rule_id`
      )
      .run(accountId, senderIgsid, timestampMs, timestampMs, ruleId);
  }

  async addMessageLog(input: AddMessageLogInput): Promise<MessageLogRecord> {
    const id = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO message_logs (
           id, account_id, sender_igsid, incoming_mid, incoming_text,
           matched_rule_id, matched_rule_name, reply_text, status, error_message, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.accountId,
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

    const row = this.db
      .prepare('SELECT * FROM message_logs WHERE id = ?')
      .get(id) as MessageLogRow;
    return mapMessageLogRow(row);
  }

  async listMessageLogs(accountId: string, limit = 50): Promise<MessageLogRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = this.db
      .prepare('SELECT * FROM message_logs WHERE account_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(accountId, safeLimit) as MessageLogRow[];
    return rows.map(mapMessageLogRow);
  }
}

export class PostgresAutomationStore implements AutomationStore {
  private readonly pool: Pool;
  private initPromise: Promise<void> | null = null;

  constructor(databaseUrl: string) {
    const isLocal =
      databaseUrl.includes('localhost') ||
      databaseUrl.includes('127.0.0.1');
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

      create index if not exists idx_accounts_app_scoped_id
        on public.accounts (app_scoped_id);

      create table if not exists public.rules (
        id text primary key,
        account_id text not null references public.accounts(id) on delete cascade,
        name text not null,
        match_type text not null,
        keywords_json text not null,
        reply_text text not null,
        quick_replies_json text,
        priority integer not null default 100,
        case_sensitive integer not null default 0,
        is_active integer not null default 1,
        created_at bigint not null,
        updated_at bigint not null
      );

      create index if not exists idx_rules_account_priority
        on public.rules (account_id, priority, created_at);

      create table if not exists public.processed_events (
        event_key text primary key,
        account_id text not null,
        created_at bigint not null
      );

      create index if not exists idx_processed_events_created_at
        on public.processed_events (created_at);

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

      create index if not exists idx_message_logs_account_created
        on public.message_logs (account_id, created_at desc);

      alter table public.accounts enable row level security;
      alter table public.rules enable row level security;
      alter table public.processed_events enable row level security;
      alter table public.sender_cooldowns enable row level security;
      alter table public.message_logs enable row level security;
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
         set app_scoped_id = coalesce($1, app_scoped_id),
             username = $2,
             account_type = coalesce($3, account_type),
             auth_mode = $4,
             access_token_enc = $5,
             token_expires_at = $6,
             updated_at = $7
         where id = $8`,
        [
          input.appScopedId ?? null,
          input.username,
          input.accountType ?? null,
          authMode,
          input.accessTokenEnc,
          input.tokenExpiresAt,
          now,
          existing.id,
        ]
      );
      return { account: (await this.getAccountById(existing.id))!, isNew: false };
    }

    const id = crypto.randomUUID();
    await this.pool.query(
      `insert into public.accounts (
         id, ig_user_id, app_scoped_id, username, account_type, auth_mode,
         access_token_enc, token_expires_at, is_active,
         default_reply_enabled, cooldown_seconds, created_at, updated_at
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, 1, 0, 10, $9, $10)`,
      [
        id,
        input.igUserId,
        input.appScopedId ?? null,
        input.username,
        input.accountType ?? null,
        authMode,
        input.accessTokenEnc,
        input.tokenExpiresAt,
        now,
        now,
      ]
    );
    return { account: (await this.getAccountById(id))!, isNew: true };
  }

  async listAccounts(): Promise<AccountRecord[]> {
    const res = await this.pool.query<AccountRow>(
      'select * from public.accounts order by created_at desc'
    );
    return res.rows.map(mapAccountRow);
  }

  async getAccountById(id: string): Promise<AccountRecord | null> {
    const res = await this.pool.query<AccountRow>(
      'select * from public.accounts where id = $1',
      [id]
    );
    return res.rows[0] ? mapAccountRow(res.rows[0]) : null;
  }

  async getAccountByIgId(igId: string): Promise<AccountRecord | null> {
    const res = await this.pool.query<AccountRow>(
      'select * from public.accounts where ig_user_id = $1 or app_scoped_id = $2 limit 1',
      [igId, igId]
    );
    return res.rows[0] ? mapAccountRow(res.rows[0]) : null;
  }

  async updateAccountSettings(
    id: string,
    input: UpdateAccountSettingsInput
  ): Promise<AccountRecord | null> {
    const existing = await this.getAccountById(id);
    if (!existing) return null;

    await this.pool.query(
      `update public.accounts
       set is_active = $1,
           default_reply_enabled = $2,
           default_reply_text = $3,
           cooldown_seconds = $4,
           updated_at = $5
       where id = $6`,
      [
        input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        input.defaultReplyEnabled !== undefined
          ? input.defaultReplyEnabled
            ? 1
            : 0
          : existing.defaultReplyEnabled
            ? 1
            : 0,
        input.defaultReplyText ?? existing.defaultReplyText,
        input.cooldownSeconds ?? existing.cooldownSeconds,
        Date.now(),
        id,
      ]
    );
    return this.getAccountById(id);
  }

  async updateAccountToken(id: string, accessTokenEnc: string, tokenExpiresAt: number): Promise<void> {
    await this.pool.query(
      'update public.accounts set access_token_enc = $1, token_expires_at = $2, updated_at = $3 where id = $4',
      [accessTokenEnc, tokenExpiresAt, Date.now(), id]
    );
  }

  async deleteAccount(id: string): Promise<boolean> {
    const res = await this.pool.query('delete from public.accounts where id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async listExpiringAccounts(withinMs: number, now = Date.now()): Promise<AccountRecord[]> {
    const cutoff = now + withinMs;
    const res = await this.pool.query<AccountRow>(
      'select * from public.accounts where is_active = 1 and token_expires_at > $1 and token_expires_at <= $2',
      [now, cutoff]
    );
    return res.rows.map(mapAccountRow);
  }

  async listRules(accountId: string): Promise<RuleRecord[]> {
    const res = await this.pool.query<RuleRow>(
      'select * from public.rules where account_id = $1 order by priority asc, created_at asc',
      [accountId]
    );
    return res.rows.map(mapRuleRow);
  }

  async getRuleById(ruleId: string, accountId?: string): Promise<RuleRecord | null> {
    const res = accountId
      ? await this.pool.query<RuleRow>(
          'select * from public.rules where id = $1 and account_id = $2',
          [ruleId, accountId]
        )
      : await this.pool.query<RuleRow>(
          'select * from public.rules where id = $1',
          [ruleId]
        );
    return res.rows[0] ? mapRuleRow(res.rows[0]) : null;
  }

  async createRule(input: CreateRuleInput): Promise<RuleRecord> {
    const now = Date.now();
    const id = crypto.randomUUID();
    await this.pool.query(
      `insert into public.rules (
         id, account_id, name, match_type, keywords_json, reply_text,
         quick_replies_json, priority, case_sensitive, is_active, created_at, updated_at
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        input.accountId,
        input.name,
        input.matchType,
        JSON.stringify(input.keywords),
        input.replyText,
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

  async updateRule(
    ruleId: string,
    accountId: string,
    input: UpdateRuleInput
  ): Promise<RuleRecord | null> {
    const existing = await this.getRuleById(ruleId, accountId);
    if (!existing) return null;

    await this.pool.query(
      `update public.rules
       set name = $1,
           match_type = $2,
           keywords_json = $3,
           reply_text = $4,
           quick_replies_json = $5,
           priority = $6,
           case_sensitive = $7,
           is_active = $8,
           updated_at = $9
       where id = $10 and account_id = $11`,
      [
        input.name ?? existing.name,
        input.matchType ?? existing.matchType,
        JSON.stringify(input.keywords ?? existing.keywords),
        input.replyText ?? existing.replyText,
        JSON.stringify(input.quickReplies ?? existing.quickReplies),
        input.priority ?? existing.priority,
        input.caseSensitive !== undefined
          ? input.caseSensitive
            ? 1
            : 0
          : existing.caseSensitive
            ? 1
            : 0,
        input.isActive !== undefined
          ? input.isActive
            ? 1
            : 0
          : existing.isActive
            ? 1
            : 0,
        Date.now(),
        ruleId,
        accountId,
      ]
    );
    return this.getRuleById(ruleId, accountId);
  }

  async deleteRule(ruleId: string, accountId: string): Promise<boolean> {
    const res = await this.pool.query(
      'delete from public.rules where id = $1 and account_id = $2',
      [ruleId, accountId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async seedDefaultRulesIfEmpty(accountId: string): Promise<void> {
    const existing = await this.listRules(accountId);
    if (existing.length > 0) return;
    await this.createRule(buildDefaultWelcomeRule(accountId));
    await this.createRule(buildDefaultPricingRule(accountId));
  }

  async markEventProcessedIfNew(eventKey: string, accountId: string): Promise<boolean> {
    const res = await this.pool.query(
      `insert into public.processed_events (event_key, account_id, created_at)
       values ($1, $2, $3)
       on conflict (event_key) do nothing`,
      [eventKey, accountId, Date.now()]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async pruneOldProcessedEvents(olderThanMs: number): Promise<number> {
    const cutoff = Date.now() - olderThanMs;
    const res = await this.pool.query(
      'delete from public.processed_events where created_at < $1',
      [cutoff]
    );
    return res.rowCount ?? 0;
  }

  async getSenderState(accountId: string, senderIgsid: string): Promise<SenderState | null> {
    const res = await this.pool.query<SenderStateRow>(
      'select * from public.sender_cooldowns where account_id = $1 and sender_igsid = $2',
      [accountId, senderIgsid]
    );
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

  async recordAutoReply(
    accountId: string,
    senderIgsid: string,
    timestampMs: number,
    ruleId: string | null
  ): Promise<void> {
    await this.pool.query(
      `insert into public.sender_cooldowns (
         account_id, sender_igsid, last_user_msg_at, last_auto_reply_at, last_rule_id
       ) values ($1, $2, $3, $4, $5)
       on conflict (account_id, sender_igsid)
       do update set last_auto_reply_at = excluded.last_auto_reply_at,
                     last_rule_id = excluded.last_rule_id`,
      [accountId, senderIgsid, timestampMs, timestampMs, ruleId]
    );
  }

  async addMessageLog(input: AddMessageLogInput): Promise<MessageLogRecord> {
    const id = crypto.randomUUID();
    const now = Date.now();
    const res = await this.pool.query<MessageLogRow>(
      `insert into public.message_logs (
         id, account_id, sender_igsid, incoming_mid, incoming_text,
         matched_rule_id, matched_rule_name, reply_text, status, error_message, created_at
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       returning *`,
      [
        id,
        input.accountId,
        input.senderIgsid,
        input.incomingMid ?? null,
        input.incomingText,
        input.matchedRuleId ?? null,
        input.matchedRuleName ?? null,
        input.replyText ?? null,
        input.status,
        input.errorMessage ?? null,
        now,
      ]
    );
    return mapMessageLogRow(res.rows[0]);
  }

  async listMessageLogs(accountId: string, limit = 50): Promise<MessageLogRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const res = await this.pool.query<MessageLogRow>(
      'select * from public.message_logs where account_id = $1 order by created_at desc limit $2',
      [accountId, safeLimit]
    );
    return res.rows.map(mapMessageLogRow);
  }
}

export class MissingDatabaseUrlErrorStore implements AutomationStore {
  private readonly message =
    'DATABASE_URL is not set. Add your Supabase Postgres connection string as DATABASE_URL in Vercel → Settings → Environment Variables, then redeploy.';

  private fail(): never {
    throw new Error(this.message);
  }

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
