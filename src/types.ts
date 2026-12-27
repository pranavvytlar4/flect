export type RuleMatchType = 'exact' | 'contains' | 'starts_with' | 'regex';
export type AuthMode = 'unified' | 'instagram_login';

export interface QuickReplyOption {
  title: string;
  payload: string;
}

export interface AccountRecord {
  id: string;
  igUserId: string;
  appScopedId: string | null;
  username: string;
  accountType: string | null;
  authMode: AuthMode;
  accessTokenEnc: string;
  tokenExpiresAt: number;
  isActive: boolean;
  defaultReplyEnabled: boolean;
  defaultReplyText: string;
  cooldownSeconds: number;
  createdAt: number;
  updatedAt: number;
}

export interface PublicAccount {
  id: string;
  igUserId: string;
  appScopedId: string | null;
  username: string;
  accountType: string | null;
  authMode: AuthMode;
  tokenExpiresAt: number;
  tokenStatus: 'valid' | 'expiring_soon' | 'expired' | 'never_expires';
  isActive: boolean;
  defaultReplyEnabled: boolean;
  defaultReplyText: string;
  cooldownSeconds: number;
  createdAt: number;
  updatedAt: number;
}

export interface RuleRecord {
  id: string;
  accountId: string;
  name: string;
  matchType: RuleMatchType;
  keywords: string[];
  replyText: string;
  quickReplies: QuickReplyOption[];
  priority: number;
  caseSensitive: boolean;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export type MessageLogStatus =
  | 'replied'
  | 'skipped_no_match'
  | 'skipped_cooldown'
  | 'skipped_echo'
  | 'skipped_duplicate'
  | 'skipped_inactive'
  | 'skipped_window_expired'
  | 'error';

export interface MessageLogRecord {
  id: string;
  accountId: string;
  senderIgsid: string;
  incomingMid: string | null;
  incomingText: string;
  matchedRuleId: string | null;
  matchedRuleName: string | null;
  replyText: string | null;
  status: MessageLogStatus;
  errorMessage: string | null;
  createdAt: number;
}

export interface SenderState {
  accountId: string;
  senderIgsid: string;
  lastUserMsgAt: number;
  lastAutoReplyAt: number | null;
  lastRuleId: string | null;
}

export interface InstagramWebhookPayload {
  object?: string;
  entry?: InstagramWebhookEntry[];
}

export interface InstagramWebhookEntry {
  id?: string;
  time?: number;
  messaging?: InstagramMessagingEvent[];
}

export interface InstagramMessagingEvent {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    quick_reply?: { payload?: string };
  };
  postback?: {
    mid?: string;
    title?: string;
    payload?: string;
  };
}
