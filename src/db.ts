import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

interface AccountRow {
  id: string;
  ig_user_id: string;
  app_scoped_id: string | null;
  username: string;
  account_type: string | null;
  auth_mode: string | null;
  access_token_enc: string;
  token_expires_at: number;
  is_active: number;
  default_reply_enabled: number;
  default_reply_text: string;
  cooldown_seconds: number;
  created_at: number;
  updated_at: number;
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
  created_at: number;
  updated_at: number;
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
  created_at: number;
}

interface SenderStateRow {
  account_id: string;
  sender_igsid: string;
  last_user_msg_at: number;
  last_auto_reply_at: number | null;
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
    tokenExpiresAt: row.token_expires_at,
    isActive: row.is_active === 1,
    defaultReplyEnabled: row.default_reply_enabled === 1,
    defaultReplyText: row.default_reply_text,
    cooldownSeconds: row.cooldown_seconds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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
    priority: row.priority,
    caseSensitive: row.case_sensitive === 1,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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
    createdAt: row.created_at,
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

export class AutomationStore {
  private readonly db: DatabaseSync;

  constructor(databasePath: string) {
    if (databasePath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
    }
    this.db = new DatabaseSync(databasePath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (databasePath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.migrate();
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

  close(): void {
    this.db.close();
  }

  upsertAccount(input: UpsertAccountInput): { account: AccountRecord; isNew: boolean } {
    const now = Date.now();
    const authMode = input.authMode ?? 'instagram_login';
    const existing = this.getAccountByIgId(input.igUserId);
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
      return { account: this.getAccountById(existing.id)!, isNew: false };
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

    return { account: this.getAccountById(id)!, isNew: true };
  }

  listAccounts(): AccountRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM accounts ORDER BY created_at DESC')
      .all() as unknown as AccountRow[];
    return rows.map(mapAccountRow);
  }

  getAccountById(id: string): AccountRecord | null {
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE id = ?')
      .get(id) as unknown as AccountRow | undefined;
    return row ? mapAccountRow(row) : null;
  }

  getAccountByIgId(igId: string): AccountRecord | null {
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE ig_user_id = ? OR app_scoped_id = ? LIMIT 1')
      .get(igId, igId) as unknown as AccountRow | undefined;
    return row ? mapAccountRow(row) : null;
  }

  updateAccountSettings(
    id: string,
    input: UpdateAccountSettingsInput
  ): AccountRecord | null {
    const existing = this.getAccountById(id);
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

  updateAccountToken(id: string, accessTokenEnc: string, tokenExpiresAt: number): void {
    this.db
      .prepare(
        `UPDATE accounts SET access_token_enc = ?, token_expires_at = ?, updated_at = ? WHERE id = ?`
      )
      .run(accessTokenEnc, tokenExpiresAt, Date.now(), id);
  }

  deleteAccount(id: string): boolean {
    const res = this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  listExpiringAccounts(withinMs: number, now = Date.now()): AccountRecord[] {
    const cutoff = now + withinMs;
    const rows = this.db
      .prepare(
        'SELECT * FROM accounts WHERE is_active = 1 AND token_expires_at > ? AND token_expires_at <= ?'
      )
      .all(now, cutoff) as unknown as AccountRow[];
    return rows.map(mapAccountRow);
  }

  listRules(accountId: string): RuleRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM rules WHERE account_id = ? ORDER BY priority ASC, created_at ASC')
      .all(accountId) as unknown as RuleRow[];
    return rows.map(mapRuleRow);
  }

  getRuleById(ruleId: string, accountId?: string): RuleRecord | null {
    const row = accountId
      ? (this.db
          .prepare('SELECT * FROM rules WHERE id = ? AND account_id = ?')
          .get(ruleId, accountId) as unknown as RuleRow | undefined)
      : (this.db
          .prepare('SELECT * FROM rules WHERE id = ?')
          .get(ruleId) as unknown as RuleRow | undefined);
    return row ? mapRuleRow(row) : null;
  }

  createRule(input: CreateRuleInput): RuleRecord {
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
    return this.getRuleById(id)!;
  }

  updateRule(
    ruleId: string,
    accountId: string,
    input: UpdateRuleInput
  ): RuleRecord | null {
    const existing = this.getRuleById(ruleId, accountId);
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

  deleteRule(ruleId: string, accountId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM rules WHERE id = ? AND account_id = ?')
      .run(ruleId, accountId);
    return Number(res.changes) > 0;
  }

  seedDefaultRulesIfEmpty(accountId: string): void {
    const existing = this.listRules(accountId);
    if (existing.length > 0) return;

    this.createRule({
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
    });

    this.createRule({
      accountId,
      name: 'Pricing Info (Example)',
      matchType: 'contains',
      keywords: ['price', 'pricing', 'cost', 'plans'],
      replyText: 'You can customize this auto-reply with your pricing or booking link!',
      priority: 20,
      caseSensitive: false,
      isActive: false,
    });
  }

  markEventProcessedIfNew(eventKey: string, accountId: string): boolean {
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO processed_events (event_key, account_id, created_at)
         VALUES (?, ?, ?)`
      )
      .run(eventKey, accountId, Date.now());
    return Number(res.changes) > 0;
  }

  pruneOldProcessedEvents(olderThanMs: number): number {
    const cutoff = Date.now() - olderThanMs;
    const res = this.db
      .prepare('DELETE FROM processed_events WHERE created_at < ?')
      .run(cutoff);
    return Number(res.changes);
  }

  getSenderState(accountId: string, senderIgsid: string): SenderState | null {
    const row = this.db
      .prepare('SELECT * FROM sender_cooldowns WHERE account_id = ? AND sender_igsid = ?')
      .get(accountId, senderIgsid) as unknown as SenderStateRow | undefined;
    if (!row) return null;
    return {
      accountId: row.account_id,
      senderIgsid: row.sender_igsid,
      lastUserMsgAt: row.last_user_msg_at,
      lastAutoReplyAt: row.last_auto_reply_at,
      lastRuleId: row.last_rule_id,
    };
  }

  recordUserMessage(accountId: string, senderIgsid: string, timestampMs: number): void {
    this.db
      .prepare(
        `INSERT INTO sender_cooldowns (account_id, sender_igsid, last_user_msg_at)
         VALUES (?, ?, ?)
         ON CONFLICT(account_id, sender_igsid)
         DO UPDATE SET last_user_msg_at = MAX(last_user_msg_at, excluded.last_user_msg_at)`
      )
      .run(accountId, senderIgsid, timestampMs);
  }

  recordAutoReply(
    accountId: string,
    senderIgsid: string,
    timestampMs: number,
    ruleId: string | null
  ): void {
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

  addMessageLog(input: AddMessageLogInput): MessageLogRecord {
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
      .get(id) as unknown as MessageLogRow;
    return mapMessageLogRow(row);
  }

  listMessageLogs(accountId: string, limit = 50): MessageLogRecord[] {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = this.db
      .prepare('SELECT * FROM message_logs WHERE account_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(accountId, safeLimit) as unknown as MessageLogRow[];
    return rows.map(mapMessageLogRow);
  }
}
