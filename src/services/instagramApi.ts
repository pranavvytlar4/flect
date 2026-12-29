import type { AuthMode, QuickReplyOption } from '../types';

export interface InstagramApiClientOptions {
  authMode: AuthMode;
  appId: string;
  appSecret: string;
  metaConfigId?: string;
  redirectUri: string;
  graphApiVersion: string;
  fetchImpl?: typeof fetch;
}

export interface ShortLivedTokenResult {
  accessToken: string;
  userId?: string;
}

export interface LongLivedTokenResult {
  accessToken: string;
  tokenType: string;
  expiresInSeconds: number;
}

export interface ExchangeCodeResult {
  accessToken: string;
  /** Null means non-expiring token (Unified Login System User Access Token). */
  expiresInSeconds: number | null;
}

export interface InstagramProfile {
  igUserId: string;
  appScopedId: string | null;
  username: string;
  accountType: string | null;
}

export interface SendMessageParams {
  igUserId: string;
  recipientIgsid: string;
  text: string;
  quickReplies?: QuickReplyOption[];
  accessToken: string;
  authMode?: AuthMode;
}

export interface SendMessageResult {
  recipientId: string;
  messageId: string;
}

export interface ReplyToCommentParams {
  commentId: string;
  message: string;
  accessToken: string;
  authMode?: AuthMode;
}

export interface SendPrivateReplyParams {
  igUserId: string;
  commentId: string;
  text: string;
  quickReplies?: QuickReplyOption[];
  accessToken: string;
  authMode?: AuthMode;
}

export interface InstagramPublicSummary {
  username: string;
  name: string | null;
  profilePictureUrl: string | null;
  followersCount: number | null;
  mediaCount: number | null;
}

export interface InstagramMediaItem {
  id: string;
  caption: string;
  mediaType: string;
  productType: string | null;
  thumbnailUrl: string | null;
  permalink: string | null;
  timestamp: string | null;
  likeCount?: number | null;
  commentsCount?: number | null;
}

export class InstagramApiError extends Error {
  readonly status: number;
  readonly code?: number;
  readonly subcode?: number;
  readonly details?: unknown;

  constructor(
    message: string,
    status: number,
    options?: { code?: number; subcode?: number; details?: unknown }
  ) {
    super(message);
    this.name = 'InstagramApiError';
    this.status = status;
    this.code = options?.code;
    this.subcode = options?.subcode;
    this.details = options?.details;
  }
}

export class InstagramApiClient {
  private readonly authMode: AuthMode;
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly metaConfigId: string;
  private readonly redirectUri: string;
  private readonly graphApiVersion: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: InstagramApiClientOptions) {
    this.authMode = options.authMode;
    this.appId = options.appId;
    this.appSecret = options.appSecret;
    this.metaConfigId = options.metaConfigId ?? '';
    this.redirectUri = options.redirectUri;
    this.graphApiVersion = options.graphApiVersion;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private graphHost(mode: AuthMode = this.authMode): string {
    return mode === 'unified' ? 'https://graph.facebook.com' : 'https://graph.instagram.com';
  }

  buildAuthorizationUrl(state: string): string {
    if (this.authMode === 'unified') {
      const params = new URLSearchParams({
        client_id: this.appId,
        config_id: this.metaConfigId,
        redirect_uri: this.redirectUri,
        response_type: 'code',
        state,
      });
      return `https://www.facebook.com/dialog/oauth?${params.toString()}`;
    }

    const params = new URLSearchParams({
      client_id: this.appId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope:
        'instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments',
      state,
    });
    return `https://www.instagram.com/oauth/authorize?${params.toString()}`;
  }

  async exchangeCodeForToken(code: string): Promise<ExchangeCodeResult> {
    if (this.authMode === 'unified') {
      const withRedirectParams = new URLSearchParams({
        client_id: this.appId,
        client_secret: this.appSecret,
        redirect_uri: this.redirectUri,
        code,
      });

      let data: { access_token?: string; token_type?: string; expires_in?: number };
      try {
        data = await this.requestJson<{
          access_token?: string;
          token_type?: string;
          expires_in?: number;
        }>(
          `https://graph.facebook.com/${this.graphApiVersion}/oauth/access_token?${withRedirectParams.toString()}`,
          { method: 'GET' }
        );
      } catch (err) {
        if (err instanceof InstagramApiError && err.code === 100 && err.subcode !== 36008) {
          const withoutRedirectParams = new URLSearchParams({
            client_id: this.appId,
            client_secret: this.appSecret,
            code,
          });
          data = await this.requestJson<{
            access_token?: string;
            token_type?: string;
            expires_in?: number;
          }>(
            `https://graph.facebook.com/${this.graphApiVersion}/oauth/access_token?${withoutRedirectParams.toString()}`,
            { method: 'GET' }
          );
        } else {
          throw err;
        }
      }

      if (!data.access_token) {
        throw new InstagramApiError('Missing access_token in Unified Login token exchange.', 502, {
          details: data,
        });
      }

      return {
        accessToken: data.access_token,
        expiresInSeconds:
          typeof data.expires_in === 'number' && data.expires_in > 0 ? data.expires_in : null,
      };
    }

    const shortLived = await this.exchangeCodeForShortLivedToken(code);
    const longLived = await this.exchangeForLongLivedToken(shortLived.accessToken);
    return {
      accessToken: longLived.accessToken,
      expiresInSeconds: longLived.expiresInSeconds,
    };
  }

  async exchangeCodeForShortLivedToken(code: string): Promise<ShortLivedTokenResult> {
    const body = new URLSearchParams({
      client_id: this.appId,
      client_secret: this.appSecret,
      grant_type: 'authorization_code',
      redirect_uri: this.redirectUri,
      code,
    });

    const data = await this.requestJson<{
      access_token?: string;
      user_id?: string | number;
      data?: Array<{ access_token?: string; user_id?: string | number }>;
    }>('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const entry = Array.isArray(data.data) && data.data.length > 0 ? data.data[0] : data;
    if (!entry.access_token) {
      throw new InstagramApiError('Missing access_token in OAuth code exchange response.', 502, {
        details: data,
      });
    }

    return {
      accessToken: entry.access_token,
      userId: entry.user_id !== undefined ? String(entry.user_id) : undefined,
    };
  }

  async exchangeForLongLivedToken(shortLivedToken: string): Promise<LongLivedTokenResult> {
    const params = new URLSearchParams({
      grant_type: 'ig_exchange_token',
      client_secret: this.appSecret,
      access_token: shortLivedToken,
    });

    const data = await this.requestJson<{
      access_token?: string;
      token_type?: string;
      expires_in?: number;
    }>(`https://graph.instagram.com/access_token?${params.toString()}`, {
      method: 'GET',
    });

    if (!data.access_token) {
      throw new InstagramApiError('Missing access_token in long-lived token exchange.', 502, {
        details: data,
      });
    }

    return {
      accessToken: data.access_token,
      tokenType: data.token_type ?? 'bearer',
      expiresInSeconds: typeof data.expires_in === 'number' ? data.expires_in : 5184000,
    };
  }

  async refreshLongLivedToken(longLivedToken: string): Promise<LongLivedTokenResult> {
    const params = new URLSearchParams({
      grant_type: 'ig_refresh_token',
      access_token: longLivedToken,
    });

    const data = await this.requestJson<{
      access_token?: string;
      token_type?: string;
      expires_in?: number;
    }>(`https://graph.instagram.com/refresh_access_token?${params.toString()}`, {
      method: 'GET',
    });

    if (!data.access_token) {
      throw new InstagramApiError('Missing access_token in token refresh response.', 502, {
        details: data,
      });
    }

    return {
      accessToken: data.access_token,
      tokenType: data.token_type ?? 'bearer',
      expiresInSeconds: typeof data.expires_in === 'number' ? data.expires_in : 5184000,
    };
  }

  async getConnectedProfiles(accessToken: string): Promise<InstagramProfile[]> {
    if (this.authMode !== 'unified') {
      return [await this.getProfile(accessToken)];
    }

    const params = new URLSearchParams({
      fields: 'id,username',
      access_token: accessToken,
    });

    const assigned = await this.requestJson<{
      data?: Array<{ id?: string; username?: string }>;
    }>(
      `https://graph.facebook.com/${this.graphApiVersion}/me/assigned_instagram_accounts?${params.toString()}`,
      { method: 'GET' }
    );

    if (Array.isArray(assigned.data) && assigned.data.length > 0) {
      const profiles = assigned.data
        .filter((item) => Boolean(item.id))
        .map((item) => ({
          igUserId: String(item.id),
          appScopedId: null,
          username: item.username || String(item.id),
          accountType: 'BUSINESS',
        }));
      if (profiles.length > 0) {
        return profiles;
      }
    }

    // Fallback: inspect granular_scopes.target_ids from /debug_token if assigned_instagram_accounts is empty
    const debugParams = new URLSearchParams({
      input_token: accessToken,
      access_token: `${this.appId}|${this.appSecret}`,
    });
    const debug = await this.requestJson<{
      data?: {
        granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
      };
    }>(`https://graph.facebook.com/debug_token?${debugParams.toString()}`, {
      method: 'GET',
    });

    const targetIds = new Set<string>();
    for (const gs of debug.data?.granular_scopes ?? []) {
      for (const tid of gs.target_ids ?? []) {
        targetIds.add(String(tid));
      }
    }

    const profiles: InstagramProfile[] = [];
    for (const tid of targetIds) {
      try {
        const p = await this.requestJson<{ id?: string; username?: string }>(
          `https://graph.facebook.com/${this.graphApiVersion}/${encodeURIComponent(tid)}?fields=id,username&access_token=${encodeURIComponent(accessToken)}`,
          { method: 'GET' }
        );
        profiles.push({
          igUserId: String(p.id || tid),
          appScopedId: null,
          username: p.username || tid,
          accountType: 'BUSINESS',
        });
      } catch {
        // Ignore non-Instagram target IDs (e.g., ad accounts)
      }
    }

    if (profiles.length === 0) {
      throw new InstagramApiError(
        'No Instagram Business/Creator accounts were granted during Unified Login.',
        400
      );
    }

    return profiles;
  }

  async getProfile(accessToken: string): Promise<InstagramProfile> {
    const params = new URLSearchParams({
      fields: 'user_id,username,account_type',
      access_token: accessToken,
    });

    const data = await this.requestJson<{
      id?: string;
      user_id?: string;
      username?: string;
      account_type?: string;
    }>(`https://graph.instagram.com/${this.graphApiVersion}/me?${params.toString()}`, {
      method: 'GET',
    });

    const igUserId = data.user_id || data.id;
    if (!igUserId || !data.username) {
      throw new InstagramApiError('Incomplete profile returned by Instagram /me endpoint.', 502, {
        details: data,
      });
    }

    return {
      igUserId: String(igUserId),
      appScopedId: data.id ? String(data.id) : null,
      username: data.username,
      accountType: data.account_type ?? null,
    };
  }

  async subscribeAppToWebhooks(
    igUserId: string,
    accessToken: string,
    authMode: AuthMode = this.authMode
  ): Promise<boolean> {
    const params = new URLSearchParams({
      subscribed_fields: 'messages,message_reactions',
      access_token: accessToken,
    });

    const data = await this.requestJson<{ success?: boolean }>(
      `${this.graphHost(authMode)}/${this.graphApiVersion}/${encodeURIComponent(igUserId)}/subscribed_apps?${params.toString()}`,
      { method: 'POST' }
    );

    return Boolean(data.success ?? true);
  }

  private buildMessageBody(text: string, quickReplies?: QuickReplyOption[]): Record<string, unknown> {
    const list = quickReplies ?? [];
    const linkButtons = list.filter((qr) => qr.url && /^https?:\/\//i.test(qr.url));
    if (linkButtons.length > 0) {
      return {
        attachment: {
          type: 'template',
          payload: {
            template_type: 'button',
            text: text.slice(0, 640),
            buttons: linkButtons.slice(0, 3).map((b) => ({
              type: 'web_url',
              url: b.url!,
              title: b.title.slice(0, 20),
            })),
          },
        },
      };
    }

    const messageBody: Record<string, unknown> = { text };
    if (list.length > 0) {
      messageBody.quick_replies = list.slice(0, 13).map((qr) => ({
        content_type: 'text',
        title: qr.title.slice(0, 20),
        payload: qr.payload.slice(0, 1000),
      }));
    }
    return messageBody;
  }

  async sendMessage(params: SendMessageParams): Promise<SendMessageResult> {
    const messageBody = this.buildMessageBody(params.text, params.quickReplies);

    const host = this.graphHost(params.authMode ?? this.authMode);
    const data = await this.requestJson<{
      recipient_id?: string;
      message_id?: string;
    }>(
      `${host}/${this.graphApiVersion}/${encodeURIComponent(params.igUserId)}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: JSON.stringify({
          recipient: { id: params.recipientIgsid },
          message: messageBody,
        }),
      }
    );

    return {
      recipientId: data.recipient_id ?? params.recipientIgsid,
      messageId: data.message_id ?? '',
    };
  }

  async replyToComment(params: ReplyToCommentParams): Promise<{ id: string }> {
    const host = this.graphHost(params.authMode ?? this.authMode);
    const data = await this.requestJson<{ id?: string }>(
      `${host}/${this.graphApiVersion}/${encodeURIComponent(params.commentId)}/replies`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: JSON.stringify({ message: params.message }),
      }
    );
    return { id: data.id ?? '' };
  }

  async sendPrivateReplyToComment(params: SendPrivateReplyParams): Promise<SendMessageResult> {
    const messageBody = this.buildMessageBody(params.text, params.quickReplies);

    const host = this.graphHost(params.authMode ?? this.authMode);
    const data = await this.requestJson<{
      recipient_id?: string;
      message_id?: string;
    }>(
      `${host}/${this.graphApiVersion}/${encodeURIComponent(params.igUserId)}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: JSON.stringify({
          recipient: { comment_id: params.commentId },
          message: messageBody,
        }),
      }
    );

    return {
      recipientId: data.recipient_id ?? '',
      messageId: data.message_id ?? '',
    };
  }

  async getUserFollowStatus(params: {
    recipientIgsid: string;
    accessToken: string;
    authMode?: AuthMode;
  }): Promise<{ isFollowing: boolean; username: string | null }> {
    const qs = new URLSearchParams({
      fields: 'username,is_user_follow_business',
      access_token: params.accessToken,
    });
    const host = this.graphHost(params.authMode ?? this.authMode);
    const data = await this.requestJson<{
      username?: string;
      is_user_follow_business?: boolean;
    }>(
      `${host}/${this.graphApiVersion}/${encodeURIComponent(params.recipientIgsid)}?${qs.toString()}`,
      { method: 'GET' }
    );
    return {
      isFollowing: data.is_user_follow_business === true,
      username: typeof data.username === 'string' ? data.username : null,
    };
  }

  async getPublicProfileSummary(params: {
    igUserId: string;
    targetUsername: string;
    ownUsername?: string;
    accessToken: string;
    authMode?: AuthMode;
  }): Promise<InstagramPublicSummary | null> {
    const cleanTarget = params.targetUsername.trim().replace(/^@+/, '').toLowerCase();
    if (!/^[a-zA-Z0-9._]{1,30}$/.test(cleanTarget)) return null;
    const mode = params.authMode ?? this.authMode;
    const host = this.graphHost(mode);

    const isSelf =
      Boolean(params.ownUsername) && params.ownUsername!.trim().toLowerCase() === cleanTarget;

    if (isSelf) {
      const qs = new URLSearchParams({
        fields: 'username,name,profile_picture_url,followers_count,media_count',
        access_token: params.accessToken,
      });
      const data = await this.requestJson<{
        username?: string;
        name?: string;
        profile_picture_url?: string;
        followers_count?: number;
        media_count?: number;
      }>(`${host}/${this.graphApiVersion}/${encodeURIComponent(params.igUserId)}?${qs.toString()}`, {
        method: 'GET',
      });
      if (!data.username) return null;
      return {
        username: data.username,
        name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : null,
        profilePictureUrl:
          typeof data.profile_picture_url === 'string' ? data.profile_picture_url : null,
        followersCount: typeof data.followers_count === 'number' ? data.followers_count : null,
        mediaCount: typeof data.media_count === 'number' ? data.media_count : null,
      };
    }

    if (mode !== 'unified') {
      return null;
    }

    const qs = new URLSearchParams({
      fields: `business_discovery.username(${cleanTarget}){username,name,profile_picture_url,followers_count,media_count}`,
      access_token: params.accessToken,
    });
    const data = await this.requestJson<{
      business_discovery?: {
        username?: string;
        name?: string;
        profile_picture_url?: string;
        followers_count?: number;
        media_count?: number;
      };
    }>(`https://graph.facebook.com/${this.graphApiVersion}/${encodeURIComponent(params.igUserId)}?${qs.toString()}`, {
      method: 'GET',
    });
    const bd = data.business_discovery;
    if (!bd?.username) return null;
    return {
      username: bd.username,
      name: typeof bd.name === 'string' && bd.name.trim() ? bd.name.trim() : null,
      profilePictureUrl:
        typeof bd.profile_picture_url === 'string' ? bd.profile_picture_url : null,
      followersCount: typeof bd.followers_count === 'number' ? bd.followers_count : null,
      mediaCount: typeof bd.media_count === 'number' ? bd.media_count : null,
    };
  }

  async listRecentMedia(params: {
    igUserId: string;
    accessToken: string;
    authMode?: AuthMode;
    limit?: number;
  }): Promise<InstagramMediaItem[]> {
    const safeLimit = Math.min(Math.max(params.limit ?? 18, 1), 30);
    const qs = new URLSearchParams({
      fields: 'id,caption,media_type,media_product_type,thumbnail_url,media_url,permalink,timestamp,like_count,comments_count',
      limit: String(safeLimit),
      access_token: params.accessToken,
    });
    const host = this.graphHost(params.authMode ?? this.authMode);
    const data = await this.requestJson<{
      data?: Array<{
        id?: string;
        caption?: string;
        media_type?: string;
        media_product_type?: string;
        thumbnail_url?: string;
        media_url?: string;
        permalink?: string;
        timestamp?: string;
        like_count?: number;
        comments_count?: number;
      }>;
    }>(
      `${host}/${this.graphApiVersion}/${encodeURIComponent(params.igUserId)}/media?${qs.toString()}`,
      { method: 'GET' }
    );

    const out: InstagramMediaItem[] = [];
    for (const item of data.data ?? []) {
      if (!item.id) continue;
      out.push({
        id: String(item.id),
        caption: item.caption ?? '',
        mediaType: item.media_type ?? 'IMAGE',
        productType: item.media_product_type ?? null,
        thumbnailUrl: item.thumbnail_url || item.media_url || null,
        permalink: item.permalink ?? null,
        timestamp: item.timestamp ?? null,
        likeCount: typeof item.like_count === 'number' ? item.like_count : null,
        commentsCount: typeof item.comments_count === 'number' ? item.comments_count : null,
      });
    }
    return out;
  }

  async listActiveStories(params: {
    igUserId: string;
    accessToken: string;
    authMode?: AuthMode;
  }): Promise<InstagramMediaItem[]> {
    const qs = new URLSearchParams({
      fields: 'id,caption,media_type,media_product_type,thumbnail_url,media_url,permalink,timestamp',
      access_token: params.accessToken,
    });
    const host = this.graphHost(params.authMode ?? this.authMode);
    const data = await this.requestJson<{
      data?: Array<{
        id?: string;
        caption?: string;
        media_type?: string;
        media_product_type?: string;
        thumbnail_url?: string;
        media_url?: string;
        permalink?: string;
        timestamp?: string;
      }>;
    }>(
      `${host}/${this.graphApiVersion}/${encodeURIComponent(params.igUserId)}/stories?${qs.toString()}`,
      { method: 'GET' }
    );

    return (data.data ?? [])
      .filter((item): item is typeof item & { id: string } => Boolean(item.id))
      .map((item) => ({
        id: String(item.id),
        caption: item.caption ?? '',
        mediaType: item.media_type ?? 'IMAGE',
        productType: item.media_product_type ?? 'STORY',
        thumbnailUrl: item.thumbnail_url || item.media_url || null,
        permalink: item.permalink ?? null,
        timestamp: item.timestamp ?? null,
      }));
  }

  private async requestJson<T>(url: string, init: RequestInit): Promise<T> {
    const response = await this.fetchImpl(url, init);
    const rawText = await response.text();
    let parsed: Record<string, unknown> = {};

    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        if (!response.ok) {
          throw new InstagramApiError(
            `Instagram API HTTP ${response.status}: ${rawText.slice(0, 300)}`,
            response.status
          );
        }
        throw new InstagramApiError('Invalid JSON response from Instagram API.', 502);
      }
    }

    if (!response.ok) {
      const errObj =
        typeof parsed.error === 'object' && parsed.error !== null
          ? (parsed.error as Record<string, unknown>)
          : parsed;
      const message =
        (typeof errObj.message === 'string' && errObj.message) ||
        (typeof parsed.error_message === 'string' && parsed.error_message) ||
        `Instagram API error (HTTP ${response.status})`;
      throw new InstagramApiError(message, response.status, {
        code: typeof errObj.code === 'number' ? errObj.code : undefined,
        subcode: typeof errObj.error_subcode === 'number' ? errObj.error_subcode : undefined,
        details: parsed,
      });
    }

    return parsed as T;
  }
}
