export type RuleMatchType = 'exact' | 'contains' | 'starts_with' | 'regex';
export type RuleChannel = 'dm' | 'comment' | 'mention';
export type AuthMode = 'unified' | 'instagram_login';

export interface QuickReplyOption {
  title: string;
  payload: string;
  url?: string;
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
  publicReplyText: string | null;
  channels: RuleChannel[];
  targetMediaId: string | null;
  requireFollow: boolean;
  followPromptText: string | null;
  quickReplies: QuickReplyOption[];
  priority: number;
  caseSensitive: boolean;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export type MessageChannel = 'ig_dm' | 'ig_comment' | 'ig_mention' | 'yt_comment';

export type MessageLogStatus =
  | 'replied'
  | 'skipped_no_match'
  | 'skipped_cooldown'
  | 'skipped_echo'
  | 'skipped_duplicate'
  | 'skipped_inactive'
  | 'skipped_window_expired'
  | 'skipped_not_following'
  | 'error';

export interface MessageLogRecord {
  id: string;
  accountId: string;
  channel: MessageChannel;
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

export interface YouTubeChannelRecord {
  id: string;
  channelId: string;
  title: string;
  handle: string | null;
  accessTokenEnc: string;
  refreshTokenEnc: string | null;
  tokenExpiresAt: number;
  isActive: boolean;
  lastPolledAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface PublicYouTubeChannel {
  id: string;
  channelId: string;
  title: string;
  handle: string | null;
  tokenExpiresAt: number;
  hasRefreshToken: boolean;
  isActive: boolean;
  lastPolledAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface YouTubeRuleRecord {
  id: string;
  channelId: string;
  name: string;
  matchType: RuleMatchType;
  keywords: string[];
  replyText: string;
  targetVideoId: string | null;
  priority: number;
  caseSensitive: boolean;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface YouTubeLogRecord {
  id: string;
  channelId: string;
  commentId: string;
  videoId: string | null;
  authorName: string;
  incomingText: string;
  matchedRuleId: string | null;
  matchedRuleName: string | null;
  replyText: string | null;
  status: MessageLogStatus;
  errorMessage: string | null;
  createdAt: number;
}

export interface AnalyticsSummary {
  days: number;
  totals: {
    totalEvents: number;
    replied: number;
    skipped: number;
    errors: number;
    matchRate: number;
  };
  byChannel: {
    ig_dm: number;
    ig_comment: number;
    ig_mention: number;
    yt_comment: number;
  };
  daily: Array<{
    date: string;
    replied: number;
    skipped: number;
    errors: number;
  }>;
  topRules: Array<{
    name: string;
    channel: MessageChannel;
    count: number;
  }>;
  highlights?: {
    bestRule: { name: string; channel: MessageChannel; count: number } | null;
    topDayReplies: { date: string; count: number } | null;
    topChannel: { channel: MessageChannel; count: number } | null;
  };
  hourly?: Array<{
    hour: number;
    replied: number;
    total: number;
  }>;
  recentActivity?: Array<{
    channel: MessageChannel;
    senderLabel: string;
    incomingText: string;
    replyText: string | null;
    matchedRuleName: string | null;
    status: string;
    errorMessage: string | null;
    createdAt: number;
  }>;
  audience?: {
    totalComments: number;
    uniqueUsers: number;
    avgPerUser: number;
    topCommenters: Array<{
      key: string;
      label: string;
      channel: MessageChannel;
      count: number;
      repliedCount: number;
      daysActive: number;
      lastAt: number;
      lastMessage: string;
    }>;
    superfans: Array<{
      key: string;
      label: string;
      channel: MessageChannel;
      count: number;
      daysActive: number;
      lastAt: number;
    }>;
    topKeywords: Array<{
      word: string;
      count: number;
    }>;
  };
}

export interface InstagramWebhookPayload {
  object?: string;
  entry?: InstagramWebhookEntry[];
}

export interface InstagramWebhookEntry {
  id?: string;
  time?: number;
  messaging?: InstagramMessagingEvent[];
  changes?: InstagramWebhookChange[];
}

export interface InstagramWebhookChange {
  field?: string;
  value?: {
    id?: string;
    comment_id?: string;
    parent_id?: string;
    text?: string;
    from?: { id?: string; username?: string };
    media?: { id?: string; media_product_type?: string };
    media_id?: string;
  };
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
    reply_to?: {
      story?: {
        id?: string;
        url?: string;
      };
    };
    attachments?: Array<{
      type?: string;
      payload?: { url?: string };
    }>;
  };
  postback?: {
    mid?: string;
    title?: string;
    payload?: string;
  };
  reaction?: {
    mid?: string;
    action?: string;
    reaction?: string;
    emoji?: string;
  };
}
