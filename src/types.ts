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
  | 'held_for_review'
  | 'undone'
  | 'posted'
  | 'updated'
  | 'uploaded'
  | 'dry_run'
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

// ---------- YouTube Pro Features (Quota, Cache, Features 1-6) ----------

export type YouTubeFeatureKey =
  | 'comment_moderation'
  | 'auto_first_comment'
  | 'growth_alerts'
  | 'live_chat_bot'
  | 'alert_box'
  | 'live_widgets'
  | 'live_overlay_theme';

export interface YouTubeQuotaSummary {
  quotaDatePt: string;
  dailyLimit: number;
  reserve: number;
  globalUsed: number;
  channelUsed: number;
  remaining: number;
  backgroundAllowed: boolean;
  byEndpoint: Record<string, number>;
}

export interface YouTubeFeatureSettingRecord<TConfig = Record<string, unknown>> {
  channelId: string;
  featureKey: YouTubeFeatureKey;
  enabled: boolean;
  config: TConfig;
  updatedAt: number;
}

export interface YouTubeThumbnailUploadRecord {
  id: string;
  channelId: string;
  videoId: string;
  sizeBytes: number;
  mimeType: string;
  contentHash: string;
  status: 'uploaded' | 'error';
  errorMessage: string | null;
  createdAt: number;
}

export interface YouTubeModerationConfig {
  bannedWords: string[];
  scamLinksEnabled: boolean;
  selfPromoEnabled: boolean;
  repeatSpamThreshold: number;
  trustedAuthors: string[];
  dryRun: boolean;
}

export interface YouTubeModerationActionRecord {
  id: string;
  channelId: string;
  commentId: string;
  videoId: string | null;
  authorChannelId: string | null;
  authorName: string;
  commentText: string;
  matchedRule: string;
  actionStatus: 'held_for_review' | 'dry_run' | 'undone' | 'error';
  isDryRun: boolean;
  undoneAt: number | null;
  createdAt: number;
}

export interface YouTubeVideoSnapshotRecord {
  id: string;
  channelId: string;
  videoId: string;
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  defaultLanguage: string | null;
  defaultAudioLanguage: string | null;
  rawSnippet: Record<string, unknown>;
  source: 'pre_edit' | 'pre_restore';
  createdAt: number;
}

export interface YouTubeFirstCommentConfig {
  templateText: string;
  enabledAt: number | null;
}

export interface YouTubeFirstCommentRecord {
  id: string;
  channelId: string;
  videoId: string;
  commentId: string | null;
  templateText: string;
  status: 'posted' | 'error';
  errorMessage: string | null;
  createdAt: number;
}

export interface YouTubeGrowthConfig {
  thresholdPct: number;
  minBaselineVideos: number;
  maxVideoAgeDays: number;
}

export interface YouTubeVideoMetricRecord {
  channelId: string;
  videoId: string;
  metricDate: string;
  publishedAt: string | null;
  title: string;
  views: number;
  likes: number;
  comments: number;
  capturedAt: number;
}

export interface YouTubeGrowthAlertRecord {
  id: string;
  channelId: string;
  videoId: string;
  metricDate: string;
  metricReason: string;
  baselineViews: number;
  actualViews: number;
  dismissedAt: number | null;
  createdAt: number;
}

export interface YouTubeLiveBotConfig {
  commands: Record<string, string>;
  userCooldownSec: number;
  globalCooldownSec: number;
  pollIntervalSec: number;
  spamModEnabled: boolean;
  bannedWords: string[];
}

export interface YouTubeLiveBotSessionRecord {
  id: string;
  channelId: string;
  broadcastId: string;
  liveChatId: string;
  status: 'running' | 'stopped' | 'ended' | 'error';
  nextPageToken: string | null;
  startedAt: number;
  stoppedAt: number | null;
  lastError: string | null;
}

export interface YouTubeLiveBotLogRecord {
  id: string;
  channelId: string;
  liveChatId: string;
  messageId: string;
  authorChannelId: string | null;
  authorName: string;
  command: string | null;
  replyText: string | null;
  status: 'replied' | 'skipped_cooldown' | 'skipped_own' | 'flagged_spam' | 'deleted_spam' | 'error';
  createdAt: number;
}
