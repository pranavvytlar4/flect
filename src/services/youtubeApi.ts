export interface YouTubeApiClientOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}

export interface YouTubeTokenResult {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
}

export interface YouTubeChannelProfile {
  channelId: string;
  title: string;
  handle: string | null;
}

export interface YouTubePublicSummary {
  title: string;
  handle: string | null;
  thumbnailUrl: string | null;
  subscriberCount: number | null;
  videoCount: number | null;
}

export interface YouTubeCommentItem {
  commentId: string;
  videoId: string | null;
  authorName: string;
  authorChannelId: string | null;
  text: string;
  publishedAtMs: number;
}

export type YouTubeVideoType = 'video' | 'short' | 'live';

export interface YouTubeVideoItem {
  id: string;
  type: YouTubeVideoType;
  title: string;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  url: string;
}

export interface GroupedYouTubeVideos {
  videos: YouTubeVideoItem[];
  shorts: YouTubeVideoItem[];
  lives: YouTubeVideoItem[];
}

export class YouTubeApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'YouTubeApiError';
    this.status = status;
  }
}

export class YouTubeApiClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly redirectUri: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: YouTubeApiClientOptions) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.redirectUri = options.redirectUri;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  buildAuthorizationUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.force-ssl',
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async exchangeCodeForTokens(code: string): Promise<YouTubeTokenResult> {
    const body = new URLSearchParams({
      code,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      redirect_uri: this.redirectUri,
      grant_type: 'authorization_code',
    });
    const data = await this.requestJson<{
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    }>('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!data.access_token) {
      throw new YouTubeApiError('Missing access_token in Google OAuth response.', 502);
    }
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? null,
      expiresInSeconds: typeof data.expires_in === 'number' ? data.expires_in : 3600,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<YouTubeTokenResult> {
    const body = new URLSearchParams({
      refresh_token: refreshToken,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      grant_type: 'refresh_token',
    });
    const data = await this.requestJson<{
      access_token?: string;
      expires_in?: number;
    }>('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!data.access_token) {
      throw new YouTubeApiError('Missing access_token in Google token refresh response.', 502);
    }
    return {
      accessToken: data.access_token,
      refreshToken,
      expiresInSeconds: typeof data.expires_in === 'number' ? data.expires_in : 3600,
    };
  }

  async getMyChannel(accessToken: string): Promise<YouTubeChannelProfile> {
    const data = await this.requestJson<{
      items?: Array<{
        id?: string;
        snippet?: { title?: string; customUrl?: string };
      }>;
    }>('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const ch = data.items?.[0];
    if (!ch?.id) {
      throw new YouTubeApiError('No YouTube channel found for this Google account.', 400);
    }
    return {
      channelId: ch.id,
      title: ch.snippet?.title || ch.id,
      handle: ch.snippet?.customUrl ?? null,
    };
  }

  async getPublicChannelSummary(
    accessToken: string,
    rawHandleOrId: string
  ): Promise<YouTubePublicSummary | null> {
    const clean = rawHandleOrId.trim().replace(/^@+/, '');
    if (!clean) return null;
    const isChannelId = /^UC[a-zA-Z0-9_-]{20,}$/.test(clean);
    const param = isChannelId
      ? `id=${encodeURIComponent(clean)}`
      : `forHandle=${encodeURIComponent(`@${clean}`)}`;

    const data = await this.requestJson<{
      items?: Array<{
        snippet?: {
          title?: string;
          customUrl?: string;
          thumbnails?: {
            medium?: { url?: string };
            high?: { url?: string };
            default?: { url?: string };
          };
        };
        statistics?: {
          subscriberCount?: string;
          hiddenSubscriberCount?: boolean;
          videoCount?: string;
        };
      }>;
    }>(`https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&${param}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    const ch = data.items?.[0];
    if (!ch?.snippet?.title) return null;
    const thumb =
      ch.snippet.thumbnails?.medium?.url ||
      ch.snippet.thumbnails?.high?.url ||
      ch.snippet.thumbnails?.default?.url ||
      null;
    const subsRaw = ch.statistics?.hiddenSubscriberCount
      ? NaN
      : Number(ch.statistics?.subscriberCount);
    const vidsRaw = Number(ch.statistics?.videoCount);

    return {
      title: ch.snippet.title,
      handle: ch.snippet.customUrl ?? `@${clean}`,
      thumbnailUrl: thumb,
      subscriberCount: Number.isFinite(subsRaw) ? subsRaw : null,
      videoCount: Number.isFinite(vidsRaw) ? vidsRaw : null,
    };
  }

  async searchChannels(
    accessToken: string,
    rawQuery: string,
    maxResults = 6
  ): Promise<YouTubePublicSummary[]> {
    const clean = rawQuery.trim().replace(/^@+/, '');
    if (clean.length < 2) return [];
    const safeLimit = Math.min(Math.max(maxResults, 1), 8);

    const exactPromise = this.getPublicChannelSummary(accessToken, clean).catch(() => null);
    const searchQs = new URLSearchParams({
      part: 'snippet',
      type: 'channel',
      q: clean,
      maxResults: String(safeLimit),
    });
    const searchPromise = this.requestJson<{
      items?: Array<{
        id?: { channelId?: string };
        snippet?: { channelId?: string };
      }>;
    }>(`https://www.googleapis.com/youtube/v3/search?${searchQs.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => ({ items: [] }));

    const [exact, searchData] = await Promise.all([exactPromise, searchPromise]);
    const ids = Array.from(
      new Set(
        (searchData.items ?? [])
          .map((it) => it.id?.channelId || it.snippet?.channelId || '')
          .filter(Boolean)
      )
    );

    const results: YouTubePublicSummary[] = [];
    const seen = new Set<string>();
    const pushUnique = (item: YouTubePublicSummary | null) => {
      if (!item) return;
      const key = (item.handle || item.title).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      results.push(item);
    };

    pushUnique(exact);

    if (ids.length > 0) {
      const chData = await this.requestJson<{
        items?: Array<{
          snippet?: {
            title?: string;
            customUrl?: string;
            thumbnails?: {
              medium?: { url?: string };
              high?: { url?: string };
              default?: { url?: string };
            };
          };
          statistics?: {
            subscriberCount?: string;
            hiddenSubscriberCount?: boolean;
            videoCount?: string;
          };
        }>;
      }>(
        `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&id=${encodeURIComponent(ids.join(','))}`,
        { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } }
      ).catch(() => ({ items: [] }));

      for (const ch of chData.items ?? []) {
        if (!ch.snippet?.title) continue;
        const thumb =
          ch.snippet.thumbnails?.medium?.url ||
          ch.snippet.thumbnails?.high?.url ||
          ch.snippet.thumbnails?.default?.url ||
          null;
        const subsRaw = ch.statistics?.hiddenSubscriberCount
          ? NaN
          : Number(ch.statistics?.subscriberCount);
        const vidsRaw = Number(ch.statistics?.videoCount);
        pushUnique({
          title: ch.snippet.title,
          handle: ch.snippet.customUrl ?? null,
          thumbnailUrl: thumb,
          subscriberCount: Number.isFinite(subsRaw) ? subsRaw : null,
          videoCount: Number.isFinite(vidsRaw) ? vidsRaw : null,
        });
      }
    }

    return results.slice(0, safeLimit);
  }

  async listRecentComments(
    accessToken: string,
    channelId: string,
    maxResults = 25
  ): Promise<YouTubeCommentItem[]> {
    const params = new URLSearchParams({
      part: 'snippet',
      allThreadsRelatedToChannelId: channelId,
      maxResults: String(Math.min(Math.max(maxResults, 1), 50)),
      order: 'time',
      textFormat: 'plainText',
    });
    const data = await this.requestJson<{
      items?: Array<{
        snippet?: {
          videoId?: string;
          topLevelComment?: {
            id?: string;
            snippet?: {
              textDisplay?: string;
              textOriginal?: string;
              authorDisplayName?: string;
              authorChannelId?: { value?: string };
              publishedAt?: string;
            };
          };
        };
      }>;
    }>(`https://www.googleapis.com/youtube/v3/commentThreads?${params.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    const out: YouTubeCommentItem[] = [];
    for (const item of data.items ?? []) {
      const top = item.snippet?.topLevelComment;
      const snip = top?.snippet;
      if (!top?.id || !snip) continue;
      const text = snip.textOriginal || snip.textDisplay || '';
      const publishedAtMs = snip.publishedAt ? Date.parse(snip.publishedAt) : Date.now();
      out.push({
        commentId: top.id,
        videoId: item.snippet?.videoId ?? null,
        authorName: snip.authorDisplayName || 'Viewer',
        authorChannelId: snip.authorChannelId?.value ?? null,
        text,
        publishedAtMs: Number.isFinite(publishedAtMs) ? publishedAtMs : Date.now(),
      });
    }
    return out;
  }

  async replyToComment(
    accessToken: string,
    parentCommentId: string,
    textOriginal: string
  ): Promise<{ id: string }> {
    const data = await this.requestJson<{ id?: string }>(
      'https://www.googleapis.com/youtube/v3/comments?part=snippet',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          snippet: {
            parentId: parentCommentId,
            textOriginal,
          },
        }),
      }
    );
    return { id: data.id ?? '' };
  }

  private async fetchPlaylistVideos(
    accessToken: string,
    playlistId: string,
    type: YouTubeVideoType,
    maxResults: number
  ): Promise<YouTubeVideoItem[]> {
    const qs = new URLSearchParams({
      part: 'snippet',
      playlistId,
      maxResults: String(Math.min(Math.max(maxResults, 1), 50)),
    });
    const plData = await this.requestJson<{
      items?: Array<{
        snippet?: {
          title?: string;
          publishedAt?: string;
          resourceId?: { videoId?: string };
          thumbnails?: {
            medium?: { url?: string };
            high?: { url?: string };
            default?: { url?: string };
          };
        };
      }>;
    }>(`https://www.googleapis.com/youtube/v3/playlistItems?${qs.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    const out: YouTubeVideoItem[] = [];
    for (const item of plData.items ?? []) {
      const snip = item.snippet;
      const vid = snip?.resourceId?.videoId;
      if (!vid) continue;
      if (snip?.title === 'Deleted video' || snip?.title === 'Private video') continue;
      const thumb =
        snip?.thumbnails?.medium?.url ||
        snip?.thumbnails?.high?.url ||
        snip?.thumbnails?.default?.url ||
        null;
      out.push({
        id: vid,
        type,
        title: snip?.title || vid,
        thumbnailUrl: thumb,
        publishedAt: snip?.publishedAt ?? null,
        url:
          type === 'short'
            ? `https://www.youtube.com/shorts/${vid}`
            : `https://www.youtube.com/watch?v=${vid}`,
      });
    }
    return out;
  }

  async listCategorizedVideos(
    accessToken: string,
    channelId: string,
    maxPerCategory = 24
  ): Promise<GroupedYouTubeVideos> {
    // YouTube auto-generated playlists: UULF = Videos, UUSH = Shorts, UULV = Live streams (1 quota unit each)
    if (channelId.startsWith('UC') && channelId.length > 2) {
      const tail = channelId.slice(2);
      const safeFetch = async (prefix: string, type: YouTubeVideoType): Promise<YouTubeVideoItem[]> => {
        try {
          return await this.fetchPlaylistVideos(accessToken, `${prefix}${tail}`, type, maxPerCategory);
        } catch (err) {
          // 404 means the channel has no uploads in that category (e.g. no Shorts or no Lives)
          if (err instanceof YouTubeApiError && (err.status === 404 || err.status === 400)) {
            return [];
          }
          throw err;
        }
      };

      const [videos, shorts, lives] = await Promise.all([
        safeFetch('UULF', 'video'),
        safeFetch('UUSH', 'short'),
        safeFetch('UULV', 'live'),
      ]);

      if (videos.length > 0 || shorts.length > 0 || lives.length > 0) {
        return { videos, shorts, lives };
      }
    }

    // Fallback: uploads playlist (if channel doesn't expose UULF/UUSH/UULV yet)
    const fallback = await this.listRecentVideos(accessToken, channelId, maxPerCategory);
    return { videos: fallback, shorts: [], lives: [] };
  }

  async listRecentVideos(
    accessToken: string,
    channelId: string,
    maxResults = 18
  ): Promise<YouTubeVideoItem[]> {
    // Use uploads playlist (2 quota units total instead of 100 for search.list!)
    const chData = await this.requestJson<{
      items?: Array<{
        contentDetails?: { relatedPlaylists?: { uploads?: string } };
      }>;
    }>(
      `https://www.googleapis.com/youtube/v3/channels?part=contentDetails&id=${encodeURIComponent(channelId)}`,
      { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const uploadsId = chData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsId) return [];

    return this.fetchPlaylistVideos(accessToken, uploadsId, 'video', maxResults);
  }

  private async requestJson<T>(url: string, init: RequestInit): Promise<T> {
    const res = await this.fetchImpl(url, init);
    const raw = await res.text();
    let parsed: Record<string, unknown> = {};
    if (raw) {
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        throw new YouTubeApiError(`YouTube API HTTP ${res.status}: ${raw.slice(0, 240)}`, res.status);
      }
    }
    if (!res.ok) {
      const errObj =
        typeof parsed.error === 'object' && parsed.error !== null
          ? (parsed.error as Record<string, unknown>)
          : parsed;
      const msg =
        (typeof errObj.message === 'string' && errObj.message) ||
        (typeof parsed.error_description === 'string' && parsed.error_description) ||
        `YouTube API error (HTTP ${res.status})`;
      throw new YouTubeApiError(msg, res.status);
    }
    return parsed as T;
  }
}
