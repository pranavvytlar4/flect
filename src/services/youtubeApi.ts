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

export interface YouTubeVideoDetails {
  id: string;
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  defaultLanguage: string | null;
  defaultAudioLanguage: string | null;
  publishedAt: string | null;
  privacyStatus: string | null;
  processingStatus: string | null;
  thumbnailUrl: string | null;
  duration: string | null;
  views: number;
  likes: number;
  comments: number;
  concurrentViewers?: number | null;
  actualStartTime?: string | null;
  actualEndTime?: string | null;
  activeLiveChatId?: string | null;
  rawSnippet: Record<string, unknown>;
}

export interface YouTubeChannelStats {
  channelId: string;
  title: string;
  handle: string | null;
  thumbnailUrl: string | null;
  subscriberCount: number | null;
  hiddenSubscriberCount: boolean;
  viewCount: number;
  videoCount: number;
}

export interface YouTubeSuperChatItem {
  id: string;
  supporterName: string;
  supporterAvatarUrl: string | null;
  displayString: string;
  amountMicros: number;
  currency: string;
  commentText: string;
  createdAt: string;
  messageType: number;
}

export interface YouTubeActiveBroadcast {
  broadcastId: string;
  title: string;
  description?: string;
  liveChatId: string | null;
  lifeCycleStatus: string;
  privacyStatus?: string | null;
  scheduledStartTime?: string | null;
  actualStartTime?: string | null;
  thumbnailUrl?: string | null;
}

export interface YouTubeLiveChatMessageItem {
  id: string;
  authorChannelId: string | null;
  authorName: string;
  text: string;
  publishedAtMs: number;
  type: string;
}

export class YouTubeApiError extends Error {
  readonly status: number;
  readonly reason: string | null;

  constructor(message: string, status: number, reason: string | null = null) {
    super(message);
    this.name = 'YouTubeApiError';
    this.status = status;
    this.reason = reason;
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

  async listLiveReplays(
    accessToken: string,
    channelId: string,
    maxResults = 20
  ): Promise<YouTubeVideoItem[]> {
    // Only fetches UULV (Live streams) = 1 API call instead of 3
    if (channelId.startsWith('UC') && channelId.length > 2) {
      try {
        return await this.fetchPlaylistVideos(accessToken, `UULV${channelId.slice(2)}`, 'live', maxResults);
      } catch (err) {
        if (err instanceof YouTubeApiError && (err.status === 404 || err.status === 400)) {
          return [];
        }
        throw err;
      }
    }
    return [];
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

  async getUploadsPlaylistId(accessToken: string, channelId: string): Promise<string | null> {
    const chData = await this.requestJson<{
      items?: Array<{
        contentDetails?: { relatedPlaylists?: { uploads?: string } };
      }>;
    }>(
      `https://www.googleapis.com/youtube/v3/channels?part=contentDetails&id=${encodeURIComponent(channelId)}`,
      { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } }
    );
    return chData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads ?? null;
  }

  async listUploadsPlaylist(
    accessToken: string,
    playlistId: string,
    maxResults = 15
  ): Promise<YouTubeVideoItem[]> {
    return this.fetchPlaylistVideos(accessToken, playlistId, 'video', maxResults);
  }

  /**
   * Batch fetch video metadata, statistics, status & processingDetails (1 quota unit per 50 videos).
   */
  async getVideoDetails(accessToken: string, videoIds: string[]): Promise<YouTubeVideoDetails[]> {
    const cleanIds = Array.from(new Set(videoIds.map((x) => x.trim()).filter(Boolean)));
    if (cleanIds.length === 0) return [];
    const results: YouTubeVideoDetails[] = [];
    for (let i = 0; i < cleanIds.length; i += 50) {
      const chunk = cleanIds.slice(i, i + 50);
      const qs = new URLSearchParams({
        part: 'snippet,statistics,status,processingDetails,contentDetails,liveStreamingDetails',
        id: chunk.join(','),
      });
      const data = await this.requestJson<{
        items?: Array<{
          id?: string;
          snippet?: Record<string, unknown>;
          statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
          status?: { privacyStatus?: string };
          processingDetails?: { processingStatus?: string };
          contentDetails?: { duration?: string };
          liveStreamingDetails?: {
            concurrentViewers?: string;
            actualStartTime?: string;
            actualEndTime?: string;
            activeLiveChatId?: string;
          };
        }>;
      }>(`https://www.googleapis.com/youtube/v3/videos?${qs.toString()}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      for (const item of data.items ?? []) {
        if (!item.id || !item.snippet) continue;
        const snip = item.snippet;
        const thumbs = snip.thumbnails as Record<string, { url?: string }> | undefined;
        const thumb =
          thumbs?.maxres?.url ||
          thumbs?.standard?.url ||
          thumbs?.high?.url ||
          thumbs?.medium?.url ||
          thumbs?.default?.url ||
          null;
        results.push({
          id: item.id,
          title: typeof snip.title === 'string' ? snip.title : item.id,
          description: typeof snip.description === 'string' ? snip.description : '',
          tags: Array.isArray(snip.tags) ? snip.tags.map(String) : [],
          categoryId: typeof snip.categoryId === 'string' ? snip.categoryId : '20',
          defaultLanguage: typeof snip.defaultLanguage === 'string' ? snip.defaultLanguage : null,
          defaultAudioLanguage:
            typeof snip.defaultAudioLanguage === 'string' ? snip.defaultAudioLanguage : null,
          publishedAt: typeof snip.publishedAt === 'string' ? snip.publishedAt : null,
          privacyStatus: item.status?.privacyStatus ?? null,
          processingStatus: item.processingDetails?.processingStatus ?? null,
          thumbnailUrl: thumb,
          duration: item.contentDetails?.duration ?? null,
          views: Number(item.statistics?.viewCount ?? 0) || 0,
          likes: Number(item.statistics?.likeCount ?? 0) || 0,
          comments: Number(item.statistics?.commentCount ?? 0) || 0,
          concurrentViewers:
            item.liveStreamingDetails?.concurrentViewers !== undefined
              ? Number(item.liveStreamingDetails.concurrentViewers)
              : null,
          actualStartTime: item.liveStreamingDetails?.actualStartTime ?? null,
          actualEndTime: item.liveStreamingDetails?.actualEndTime ?? null,
          activeLiveChatId: item.liveStreamingDetails?.activeLiveChatId ?? null,
          rawSnippet: { ...snip },
        });
      }
    }
    return results;
  }

  /**
   * Feature #1: Binary upload to thumbnails.set (50 quota units). No JSON body allowed.
   */
  async uploadThumbnail(
    accessToken: string,
    videoId: string,
    imageBuffer: Buffer,
    mimeType: 'image/jpeg' | 'image/png'
  ): Promise<{ thumbnails: Record<string, unknown> }> {
    const url = `https://youtube.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`;
    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': mimeType,
        'Content-Length': String(imageBuffer.byteLength),
      },
      body: new Uint8Array(imageBuffer),
    });
    const raw = await res.text();
    let parsed: Record<string, unknown> = {};
    if (raw) {
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        throw new YouTubeApiError(`YouTube thumbnail upload HTTP ${res.status}: ${raw.slice(0, 200)}`, res.status);
      }
    }
    if (!res.ok) {
      const { message, reason } = this.extractApiError(parsed, res.status);
      throw new YouTubeApiError(message, res.status, reason);
    }
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    const first = (items[0] ?? {}) as Record<string, unknown>;
    return { thumbnails: first };
  }

  /**
   * Feature #2: Batch moderation status update (50 quota units per call, up to 50 IDs).
   * Intentionally restricted to 'heldForReview' | 'published' so FLECT never irreversibly rejects or deletes.
   */
  async setCommentsModerationStatus(
    accessToken: string,
    commentIds: string[],
    moderationStatus: 'heldForReview' | 'published'
  ): Promise<void> {
    const clean = Array.from(new Set(commentIds.map((id) => id.trim()).filter(Boolean))).slice(0, 50);
    if (clean.length === 0) return;
    const qs = new URLSearchParams({
      id: clean.join(','),
      moderationStatus,
    });
    const res = await this.fetchImpl(
      `https://www.googleapis.com/youtube/v3/comments/setModerationStatus?${qs.toString()}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!res.ok) {
      const raw = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      } catch {
        throw new YouTubeApiError(`Moderation API HTTP ${res.status}: ${raw.slice(0, 200)}`, res.status);
      }
      const { message, reason } = this.extractApiError(parsed, res.status);
      throw new YouTubeApiError(message, res.status, reason);
    }
  }

  /**
   * Feature #3: Full-snippet replacement update (50 quota units). Caller must preserve categoryId & unchanged fields.
   */
  async updateVideoSnippet(
    accessToken: string,
    videoId: string,
    snippet: Record<string, unknown>
  ): Promise<{ id: string; snippet: Record<string, unknown> }> {
    const data = await this.requestJson<{ id?: string; snippet?: Record<string, unknown> }>(
      'https://www.googleapis.com/youtube/v3/videos?part=snippet',
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: videoId, snippet }),
      }
    );
    return { id: data.id ?? videoId, snippet: data.snippet ?? snippet };
  }

  /**
   * Feature #4: Post a top-level comment on a video (50 quota units). Pinning is not available in the official API.
   */
  async createTopLevelComment(
    accessToken: string,
    videoId: string,
    textOriginal: string
  ): Promise<{ id: string }> {
    const data = await this.requestJson<{
      id?: string;
      snippet?: { topLevelComment?: { id?: string } };
    }>('https://www.googleapis.com/youtube/v3/commentThreads?part=snippet', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        snippet: {
          videoId,
          topLevelComment: {
            snippet: { textOriginal },
          },
        },
      }),
    });
    return { id: data.snippet?.topLevelComment?.id ?? data.id ?? '' };
  }

  /**
   * Feature #6: Active live broadcasts for the signed-in channel (1 quota unit).
   */
  async listActiveBroadcasts(accessToken: string): Promise<YouTubeActiveBroadcast[]> {
    const qs = new URLSearchParams({
      part: 'snippet,status',
      broadcastStatus: 'active',
      mine: 'true',
      maxResults: '5',
    });
    const data = await this.requestJson<{
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          description?: string;
          liveChatId?: string;
          scheduledStartTime?: string;
          actualStartTime?: string;
          thumbnails?: {
            high?: { url?: string };
            medium?: { url?: string };
            default?: { url?: string };
          };
        };
        status?: { lifeCycleStatus?: string; privacyStatus?: string };
      }>;
    }>(`https://www.googleapis.com/youtube/v3/liveBroadcasts?${qs.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return (data.items ?? [])
      .filter((it) => Boolean(it.id))
      .map((it) => ({
        broadcastId: it.id!,
        title: it.snippet?.title || it.id!,
        description: it.snippet?.description ?? '',
        liveChatId: it.snippet?.liveChatId ?? null,
        lifeCycleStatus: it.status?.lifeCycleStatus || 'live',
        privacyStatus: it.status?.privacyStatus ?? null,
        scheduledStartTime: it.snippet?.scheduledStartTime ?? null,
        actualStartTime: it.snippet?.actualStartTime ?? null,
        thumbnailUrl:
          it.snippet?.thumbnails?.high?.url ||
          it.snippet?.thumbnails?.medium?.url ||
          it.snippet?.thumbnails?.default?.url ||
          null,
      }));
  }

  async getChannelStats(accessToken: string, channelId: string): Promise<YouTubeChannelStats | null> {
    const qs = new URLSearchParams({
      part: 'snippet,statistics',
      id: channelId,
    });
    const data = await this.requestJson<{
      items?: Array<{
        id?: string;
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
          viewCount?: string;
          videoCount?: string;
        };
      }>;
    }>(`https://www.googleapis.com/youtube/v3/channels?${qs.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const ch = data.items?.[0];
    if (!ch?.id) return null;
    const hidden = Boolean(ch.statistics?.hiddenSubscriberCount);
    return {
      channelId: ch.id,
      title: ch.snippet?.title || ch.id,
      handle: ch.snippet?.customUrl ?? null,
      thumbnailUrl:
        ch.snippet?.thumbnails?.medium?.url ||
        ch.snippet?.thumbnails?.high?.url ||
        ch.snippet?.thumbnails?.default?.url ||
        null,
      subscriberCount: hidden ? null : Number(ch.statistics?.subscriberCount ?? 0) || 0,
      hiddenSubscriberCount: hidden,
      viewCount: Number(ch.statistics?.viewCount ?? 0) || 0,
      videoCount: Number(ch.statistics?.videoCount ?? 0) || 0,
    };
  }

  async listSuperChatEvents(accessToken: string, maxResults = 25): Promise<YouTubeSuperChatItem[]> {
    const qs = new URLSearchParams({
      part: 'snippet',
      maxResults: String(Math.min(Math.max(maxResults, 1), 50)),
    });
    try {
      const data = await this.requestJson<{
        items?: Array<{
          id?: string;
          snippet?: {
            createdAt?: string;
            amountMicros?: string;
            currency?: string;
            displayString?: string;
            commentText?: string;
            messageType?: number;
            supporterDetails?: {
              displayName?: string;
              profileImageUrl?: string;
            };
          };
        }>;
      }>(`https://www.googleapis.com/youtube/v3/superChatEvents?${qs.toString()}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return (data.items ?? [])
        .filter((it) => Boolean(it.id && it.snippet))
        .map((it) => ({
          id: it.id!,
          supporterName: it.snippet?.supporterDetails?.displayName || 'Supporter',
          supporterAvatarUrl: it.snippet?.supporterDetails?.profileImageUrl ?? null,
          displayString: it.snippet?.displayString || '',
          amountMicros: Number(it.snippet?.amountMicros ?? 0) || 0,
          currency: it.snippet?.currency || 'USD',
          commentText: it.snippet?.commentText || '',
          createdAt: it.snippet?.createdAt || new Date().toISOString(),
          messageType: Number(it.snippet?.messageType ?? 1) || 1,
        }));
    } catch (err) {
      // Channels without Super Chat / monetization return 403 or 400
      if (err instanceof YouTubeApiError && (err.status === 403 || err.status === 404 || err.status === 400)) {
        return [];
      }
      throw err;
    }
  }

  async updateLiveBroadcast(
    accessToken: string,
    broadcastId: string,
    updates: { title: string; description: string }
  ): Promise<{ id: string; title: string; description: string }> {
    const getQs = new URLSearchParams({ part: 'snippet', id: broadcastId });
    const existing = await this.requestJson<{
      items?: Array<{ id?: string; snippet?: Record<string, unknown> }>;
    }>(`https://www.googleapis.com/youtube/v3/liveBroadcasts?${getQs.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const current = existing.items?.[0]?.snippet;
    if (!current) {
      throw new YouTubeApiError('Active broadcast not found.', 404);
    }
    const nextSnippet: Record<string, unknown> = {
      ...current,
      title: updates.title.slice(0, 100),
      description: updates.description.slice(0, 5000),
    };
    delete nextSnippet.publishedAt;
    delete nextSnippet.channelId;
    delete nextSnippet.thumbnails;
    delete nextSnippet.isDefaultBroadcast;
    delete nextSnippet.liveChatId;
    const saved = await this.requestJson<{ id?: string; snippet?: { title?: string; description?: string } }>(
      'https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet',
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: broadcastId, snippet: nextSnippet }),
      }
    );
    return {
      id: saved.id ?? broadcastId,
      title: saved.snippet?.title ?? updates.title,
      description: saved.snippet?.description ?? updates.description,
    };
  }

  async transitionLiveBroadcast(
    accessToken: string,
    broadcastId: string,
    broadcastStatus: 'testing' | 'live' | 'complete'
  ): Promise<{ id: string; lifeCycleStatus: string }> {
    const qs = new URLSearchParams({
      part: 'status',
      id: broadcastId,
      broadcastStatus,
    });
    const data = await this.requestJson<{ id?: string; status?: { lifeCycleStatus?: string } }>(
      `https://www.googleapis.com/youtube/v3/liveBroadcasts/transition?${qs.toString()}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    return {
      id: data.id ?? broadcastId,
      lifeCycleStatus: data.status?.lifeCycleStatus ?? broadcastStatus,
    };
  }

  async banLiveChatUser(
    accessToken: string,
    liveChatId: string,
    bannedChannelId: string,
    banType: 'temporary' | 'permanent' = 'temporary',
    banDurationSeconds = 300
  ): Promise<{ id: string }> {
    const snippet: Record<string, unknown> = {
      liveChatId,
      type: banType,
      bannedUserDetails: { channelId: bannedChannelId },
    };
    if (banType === 'temporary') {
      snippet.banDurationSeconds = String(Math.min(Math.max(Math.floor(banDurationSeconds), 10), 86400));
    }
    const data = await this.requestJson<{ id?: string }>(
      'https://www.googleapis.com/youtube/v3/liveChat/bans?part=snippet',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ snippet }),
      }
    );
    return { id: data.id ?? '' };
  }

  async listLiveChatMessages(
    accessToken: string,
    liveChatId: string,
    pageToken?: string | null
  ): Promise<{ items: YouTubeLiveChatMessageItem[]; nextPageToken: string | null; pollingIntervalMillis: number }> {
    const qs = new URLSearchParams({
      liveChatId,
      part: 'snippet,authorDetails',
      maxResults: '100',
    });
    if (pageToken) qs.set('pageToken', pageToken);
    const data = await this.requestJson<{
      nextPageToken?: string;
      pollingIntervalMillis?: number;
      items?: Array<{
        id?: string;
        snippet?: {
          type?: string;
          publishedAt?: string;
          displayMessage?: string;
          textMessageDetails?: { messageText?: string };
        };
        authorDetails?: {
          channelId?: string;
          displayName?: string;
        };
      }>;
    }>(`https://www.googleapis.com/youtube/v3/liveChat/messages?${qs.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const items: YouTubeLiveChatMessageItem[] = [];
    for (const m of data.items ?? []) {
      if (!m.id) continue;
      const text = m.snippet?.textMessageDetails?.messageText || m.snippet?.displayMessage || '';
      const ts = m.snippet?.publishedAt ? Date.parse(m.snippet.publishedAt) : Date.now();
      items.push({
        id: m.id,
        authorChannelId: m.authorDetails?.channelId ?? null,
        authorName: m.authorDetails?.displayName || 'Viewer',
        text,
        publishedAtMs: Number.isFinite(ts) ? ts : Date.now(),
        type: m.snippet?.type || 'textMessageEvent',
      });
    }
    return {
      items,
      nextPageToken: data.nextPageToken ?? null,
      pollingIntervalMillis: Math.max(5000, Number(data.pollingIntervalMillis ?? 10_000) || 10_000),
    };
  }

  async sendLiveChatMessage(
    accessToken: string,
    liveChatId: string,
    messageText: string
  ): Promise<{ id: string }> {
    const data = await this.requestJson<{ id?: string }>(
      'https://www.googleapis.com/youtube/v3/liveChat/messages?part=snippet',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          snippet: {
            liveChatId,
            type: 'textMessageEvent',
            textMessageDetails: {
              messageText: messageText.slice(0, 200),
            },
          },
        }),
      }
    );
    return { id: data.id ?? '' };
  }

  async deleteLiveChatMessage(accessToken: string, messageId: string): Promise<void> {
    const res = await this.fetchImpl(
      `https://www.googleapis.com/youtube/v3/liveChat/messages?id=${encodeURIComponent(messageId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!res.ok) {
      const raw = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      } catch {
        throw new YouTubeApiError(`Live chat delete HTTP ${res.status}: ${raw.slice(0, 200)}`, res.status);
      }
      const { message, reason } = this.extractApiError(parsed, res.status);
      throw new YouTubeApiError(message, res.status, reason);
    }
  }

  private extractApiError(parsed: Record<string, unknown>, status: number): { message: string; reason: string | null } {
    const errObj =
      typeof parsed.error === 'object' && parsed.error !== null
        ? (parsed.error as Record<string, unknown>)
        : parsed;
    const errorsArr = Array.isArray(errObj.errors) ? (errObj.errors as Array<Record<string, unknown>>) : [];
    const reason = typeof errorsArr[0]?.reason === 'string' ? (errorsArr[0].reason as string) : null;
    const message =
      (typeof errObj.message === 'string' && errObj.message) ||
      (typeof parsed.error_description === 'string' && parsed.error_description) ||
      `YouTube API error (HTTP ${status})`;
    return { message, reason };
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
      const { message, reason } = this.extractApiError(parsed, res.status);
      throw new YouTubeApiError(message, res.status, reason);
    }
    return parsed as T;
  }
}
