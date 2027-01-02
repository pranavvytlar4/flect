import crypto from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { assertYouTubeOAuthConfigured, type AppConfig } from '../config';
import {
  createSessionToken,
  createSignedState,
  encryptToken,
  parseCookies,
  timingSafeStringEqual,
  verifySessionToken,
  verifySignedState,
} from '../crypto';
import { toPublicYouTubeChannel, type AutomationStore } from '../db';
import { MAX_THUMBNAIL_BYTES, inspectImageBuffer } from '../services/imageDimensions';
import type { ThumbnailImageProvider } from '../services/imageProvider';
import { extractYouTubeVideoId, validateRuleInput } from '../services/ruleEngine';
import {
  DEFAULT_FIRST_COMMENT_CONFIG,
  DEFAULT_GROWTH_CONFIG,
  runAutoFirstCommentPass,
  runGrowthAlertsPass,
  runLiveChatBotTick,
  runModerationPass,
} from '../services/youtubeAutomations';
import { YouTubeApiError, type YouTubeApiClient } from '../services/youtubeApi';
import {
  DEFAULT_LIVE_BOT_CONFIG,
  LiveChatCooldownTracker,
  normalizeLiveBotConfig,
} from '../services/youtubeLiveBot';
import {
  DEFAULT_MODERATION_CONFIG,
  normalizeModerationConfig,
} from '../services/youtubeModeration';
import { generateVideoOptimization } from '../services/youtubeOptimizer';
import { getValidYouTubeToken, pollYouTubeChannel } from '../services/youtubePoller';
import {
  YouTubeQuotaExceededError,
  consumeQuotaOrThrow,
  getQuotaSummary,
  markQuotaExhaustedForToday,
  withYouTubeCache,
} from '../services/youtubeQuota';
import {
  THEME_PRESETS,
  VALID_WIDGET_IDS,
  WIDGET_CATALOG,
  applyThemeToConfigs,
  getDefaultAlertBoxConfig,
  getDefaultWidgetsConfig,
  mergeWidgetsConfig,
  normalizeAlertBoxConfig,
  type AlertBoxConfig,
  type AlertEventKey,
  type LiveWidgetId,
  type LiveWidgetsConfig,
} from '../services/liveWidgets';
import type {
  RuleMatchType,
  YouTubeFirstCommentConfig,
  YouTubeGrowthConfig,
  YouTubeLiveBotConfig,
  YouTubeModerationConfig,
} from '../types';
import { renderHtmlPage } from './auth';

const VALID_MATCH_TYPES = new Set<RuleMatchType>(['exact', 'contains', 'starts_with', 'regex']);

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseKeywords(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  if (typeof raw === 'string') return raw.split(',').map((x) => x.trim()).filter(Boolean);
  return [];
}

interface AuthRequest extends Request {
  ytAuth?: { role: 'admin' | 'user'; allowedChannelIds: Set<string> | null };
}

export function createYouTubeAuthRouter(deps: {
  config: AppConfig;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  encryptionKey: Buffer | null;
}): Router {
  const router = Router();
  const { config, store, ytApi, encryptionKey } = deps;

  router.get('/youtube/connect', (req: Request, res: Response) => {
    try {
      assertYouTubeOAuthConfigured(config);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google/YouTube OAuth is not configured.';
      if (req.query.format === 'json') {
        res.status(503).json({ error: msg });
        return;
      }
      res.status(503).type('html').send(
        renderHtmlPage(
          'YouTube Setup Required',
          'YouTube OAuth Not Configured',
          `<p>${escapeHtml(msg)}</p><p>Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in your Vercel Environment Variables, then redeploy.</p>`,
          'error'
        )
      );
      return;
    }

    const state = createSignedState(config.oauthStateSecret);
    const url = ytApi.buildAuthorizationUrl(state);
    if (req.query.format === 'json') {
      res.json({ url });
      return;
    }
    res.redirect(url);
  });

  router.get('/youtube/callback', async (req: Request, res: Response) => {
    const wantsJson = req.query.format === 'json';
    const oauthErr = typeof req.query.error === 'string' ? req.query.error : '';
    if (oauthErr) {
      if (wantsJson) {
        res.status(400).json({ error: oauthErr });
        return;
      }
      res.status(400).type('html').send(
        renderHtmlPage('YouTube Cancelled', 'Authorization Cancelled', `<p>${escapeHtml(oauthErr)}</p>`, 'error')
      );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code || !state || !verifySignedState(state, config.oauthStateSecret)) {
      res.status(400).type('html').send(
        renderHtmlPage('Invalid State', 'Invalid or Expired Login Session', '<p>Please start the YouTube connection flow again.</p>', 'error')
      );
      return;
    }

    try {
      assertYouTubeOAuthConfigured(config);
      const tokens = await ytApi.exchangeCodeForTokens(code);
      const profile = await ytApi.getMyChannel(tokens.accessToken);
      const accessTokenEnc = encryptToken(tokens.accessToken, encryptionKey);
      const refreshTokenEnc = tokens.refreshToken ? encryptToken(tokens.refreshToken, encryptionKey) : null;
      const tokenExpiresAt = Date.now() + tokens.expiresInSeconds * 1000;

      const { channel, isNew } = await store.upsertYouTubeChannel({
        channelId: profile.channelId,
        title: profile.title,
        handle: profile.handle,
        accessTokenEnc,
        refreshTokenEnc,
        tokenExpiresAt,
      });

      if (isNew) {
        await store.seedDefaultYouTubeRulesIfEmpty(channel.id);
      }

      if (wantsJson) {
        res.json({ connected: true, isNew, channel: toPublicYouTubeChannel(channel) });
        return;
      }

      const cookies = parseCookies(req.headers.cookie);
      const existing = verifySessionToken(cookies.yt_session ?? '', config.oauthStateSecret);
      const merged = [...(existing?.accountIds ?? []), channel.id];
      const token = createSessionToken(config.oauthStateSecret, merged);
      const isHttps = config.publicBaseUrl.startsWith('https://') || req.secure;
      res.setHeader(
        'Set-Cookie',
        `yt_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${90 * 24 * 60 * 60}${isHttps ? '; Secure' : ''}`
      );

      res.redirect('/dashboard?platform=youtube');
    } catch (err) {
      console.error('[youtube-oauth] Callback error:', err);
      const msg = err instanceof Error ? err.message : 'Failed to connect YouTube channel.';
      if (wantsJson) {
        res.status(400).json({ error: msg });
        return;
      }
      res.status(400).type('html').send(
        renderHtmlPage('YouTube Connection Failed', 'Could Not Connect YouTube Channel', `<p>${escapeHtml(msg)}</p>`, 'error')
      );
    }
  });

  return router;
}

export function createYouTubeApiRouter(deps: {
  config: AppConfig;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  encryptionKey: Buffer | null;
  imageProvider?: ThumbnailImageProvider;
}): Router {
  const router = Router();
  const { config, store, ytApi, encryptionKey, imageProvider } = deps;
  const liveCooldowns = new LiveChatCooldownTracker();

  const isQuotaApiErr = (err: unknown): boolean =>
    err instanceof YouTubeApiError && (err.reason === 'quotaExceeded' || err.reason === 'dailyLimitExceeded');

  function sendYouTubeError(res: Response, err: unknown, fallback: string): void {
    if (err instanceof YouTubeQuotaExceededError) {
      res.status(429).json({
        error: err.message,
        quotaExceeded: true,
        remaining: err.remaining,
        required: err.required,
        quotaDatePt: err.quotaDatePt,
      });
      return;
    }
    if (err instanceof YouTubeApiError) {
      const status = err.status >= 400 && err.status < 600 ? err.status : 502;
      res.status(status).json({ error: err.message, reason: err.reason });
      return;
    }
    res.status(502).json({ error: err instanceof Error ? err.message : fallback });
  }

  function asyncHandler(fn: (req: AuthRequest, res: Response, next: NextFunction) => Promise<void>) {
    return (req: AuthRequest, res: Response, next: NextFunction): void => {
      void fn(req, res, next).catch(next);
    };
  }

  function requireYouTubeAuth(req: AuthRequest, res: Response, next: NextFunction): void {
    const headerKey = req.header('x-api-key');
    const authHeader = req.header('authorization');
    const bearer = authHeader && authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const provided = headerKey || bearer;
    if (provided && config.adminApiKey && timingSafeStringEqual(provided, config.adminApiKey)) {
      req.ytAuth = { role: 'admin', allowedChannelIds: null };
      next();
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const ytSession = verifySessionToken(cookies.yt_session ?? '', config.oauthStateSecret);
    if (ytSession && ytSession.accountIds.length > 0) {
      req.ytAuth = { role: 'user', allowedChannelIds: new Set(ytSession.accountIds) };
      next();
      return;
    }

    // Allow signed-in Instagram users to view YouTube tab status/empty list without 401 flash
    const igSession = verifySessionToken(cookies.ig_session ?? '', config.oauthStateSecret);
    if (igSession && igSession.accountIds.length > 0) {
      req.ytAuth = { role: 'user', allowedChannelIds: new Set() };
      next();
      return;
    }

    res.status(401).json({ error: 'Unauthorized: sign in first.' });
  }

  router.use(requireYouTubeAuth);

  router.param('id', (req: AuthRequest, res: Response, next: NextFunction, id: string) => {
    if (req.ytAuth?.role === 'user' && !req.ytAuth.allowedChannelIds?.has(id)) {
      res.status(403).json({ error: 'Forbidden: you do not have access to this YouTube channel.' });
      return;
    }
    next();
  });

  router.get('/channels', asyncHandler(async (req, res) => {
    const all = await store.listYouTubeChannels();
    const visible =
      req.ytAuth?.role === 'user'
        ? all.filter((c) => req.ytAuth?.allowedChannelIds?.has(c.id))
        : all;
    res.json({
      configured: Boolean(config.googleClientId && config.googleClientSecret),
      channels: visible.map(toPublicYouTubeChannel),
    });
  }));

  router.get('/channels/:id', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    res.json({
      channel: toPublicYouTubeChannel(ch),
      rules: await store.listYouTubeRules(ch.id),
      logs: await store.listYouTubeLogs(ch.id, 50),
    });
  }));

  router.patch('/channels/:id', asyncHandler(async (req, res) => {
    const isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;
    if (isActive === undefined) {
      res.status(400).json({ error: 'isActive boolean is required.' });
      return;
    }
    const updated = await store.updateYouTubeChannelActive(req.params.id, isActive);
    if (!updated) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    res.json({ channel: toPublicYouTubeChannel(updated) });
  }));

  router.delete('/channels/:id', asyncHandler(async (req, res) => {
    const deleted = await store.deleteYouTubeChannel(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    res.json({ deleted: true });
  }));

  router.post('/channels/:id/rules', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Untitled Rule';
    const matchType = body.matchType as RuleMatchType;
    if (!VALID_MATCH_TYPES.has(matchType)) {
      res.status(400).json({ error: 'Invalid matchType.' });
      return;
    }
    const keywords = parseKeywords(body.keywords);
    const replyText = typeof body.replyText === 'string' ? body.replyText : '';
    const err = validateRuleInput({ matchType, keywords, replyText });
    if (err) {
      res.status(400).json({ error: err });
      return;
    }
    const rawTarget = typeof body.targetVideoId === 'string' ? body.targetVideoId.trim() : '';
    const targetVideoId = rawTarget ? extractYouTubeVideoId(rawTarget) : null;
    if (rawTarget && !targetVideoId) {
      res.status(400).json({
        error: 'Could not extract a YouTube Short/video ID. Paste a link like https://www.youtube.com/shorts/VIDEO_ID or leave blank for all Shorts/videos.',
      });
      return;
    }

    const rule = await store.createYouTubeRule({
      channelId: ch.id,
      name,
      matchType,
      keywords,
      replyText,
      targetVideoId,
      priority: Number.isFinite(Number(body.priority)) ? Math.floor(Number(body.priority)) : 100,
      caseSensitive: body.caseSensitive === true,
      isActive: body.isActive !== false,
    });
    res.status(201).json({ rule });
  }));

  router.patch('/channels/:id/rules/:ruleId', asyncHandler(async (req, res) => {
    const existing = await store.getYouTubeRuleById(req.params.ruleId, req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Rule not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const matchType = body.matchType !== undefined ? (body.matchType as RuleMatchType) : existing.matchType;
    const keywords = body.keywords !== undefined ? parseKeywords(body.keywords) : existing.keywords;
    const replyText = typeof body.replyText === 'string' ? body.replyText : existing.replyText;
    const err = validateRuleInput({ matchType, keywords, replyText });
    if (err) {
      res.status(400).json({ error: err });
      return;
    }
    let nextTargetVideoId: string | null | undefined = undefined;
    if (body.targetVideoId !== undefined) {
      const rawTarget = typeof body.targetVideoId === 'string' ? body.targetVideoId.trim() : '';
      if (!rawTarget) {
        nextTargetVideoId = null;
      } else {
        const extracted = extractYouTubeVideoId(rawTarget);
        if (!extracted) {
          res.status(400).json({ error: 'Invalid YouTube Short/video URL or ID.' });
          return;
        }
        nextTargetVideoId = extracted;
      }
    }

    const updated = await store.updateYouTubeRule(req.params.ruleId, req.params.id, {
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined,
      matchType,
      keywords,
      replyText,
      targetVideoId: nextTargetVideoId,
      priority: Number.isFinite(Number(body.priority)) ? Math.floor(Number(body.priority)) : undefined,
      caseSensitive: typeof body.caseSensitive === 'boolean' ? body.caseSensitive : undefined,
      isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
    });
    res.json({ rule: updated });
  }));

  router.delete('/channels/:id/rules/:ruleId', asyncHandler(async (req, res) => {
    const deleted = await store.deleteYouTubeRule(req.params.ruleId, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Rule not found.' });
      return;
    }
    res.json({ deleted: true });
  }));

  router.get('/channels/:id/videos', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    try {
      const accessToken = await getValidYouTubeToken({
        channel: ch,
        store,
        ytApi,
        encryptionKey,
        now: Date.now(),
      });
      const cached = await withYouTubeCache({
        store,
        cacheKey: `yt:videos:${ch.id}`,
        channelId: ch.id,
        ttlMs: 10 * 60 * 1000,
        forceRefresh: force,
        loader: async () => {
          await consumeQuotaOrThrow({
            store,
            channelId: ch.id,
            endpoint: 'playlistItems.list',
            units: 3,
          });
          return ytApi.listCategorizedVideos(accessToken, ch.channelId, 24);
        },
      });
      const grouped = cached.data;
      const flat = [...grouped.videos, ...grouped.shorts, ...grouped.lives];
      res.json({ videos: flat, grouped, cached: cached.fromCache });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'playlistItems.list' });
      }
      res.json({
        videos: [],
        grouped: { videos: [], shorts: [], lives: [] },
        warning: err instanceof Error ? err.message : 'Could not load YouTube Shorts/videos.',
      });
    }
  }));

  router.post('/channels/:id/poll', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const result = await pollYouTubeChannel({ channel: ch, store, ytApi, encryptionKey });
    res.json({
      result,
      channel: toPublicYouTubeChannel((await store.getYouTubeChannelById(ch.id))!),
      logs: await store.listYouTubeLogs(ch.id, 50),
    });
  }));

  router.delete('/channels/:id/logs/:logId', asyncHandler(async (req, res) => {
    const deleted = await store.deleteYouTubeLog(req.params.logId, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'YouTube log entry not found.' });
      return;
    }
    res.json({ deleted: true });
  }));

  router.delete('/channels/:id/logs', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const deletedCount = await store.clearYouTubeLogs(ch.id);
    res.json({ deleted: true, deletedCount });
  }));

  // ---------- Shared Quota & Feature Summary ----------
  router.get('/channels/:id/quota', asyncHandler(async (req, res) => {
    const quota = await getQuotaSummary({ store, channelId: req.params.id });
    res.json({ quota });
  }));

  router.get('/channels/:id/features', asyncHandler(async (req, res) => {
    const [mod, firstCmt, growth, liveBot, quota] = await Promise.all([
      store.getYouTubeFeatureSetting<YouTubeModerationConfig>(req.params.id, 'comment_moderation'),
      store.getYouTubeFeatureSetting<YouTubeFirstCommentConfig>(req.params.id, 'auto_first_comment'),
      store.getYouTubeFeatureSetting<YouTubeGrowthConfig>(req.params.id, 'growth_alerts'),
      store.getYouTubeFeatureSetting<YouTubeLiveBotConfig>(req.params.id, 'live_chat_bot'),
      getQuotaSummary({ store, channelId: req.params.id }),
    ]);
    res.json({
      quota,
      features: {
        comment_moderation: { enabled: Boolean(mod?.enabled), config: normalizeModerationConfig(mod?.config) },
        auto_first_comment: { enabled: Boolean(firstCmt?.enabled), config: { ...DEFAULT_FIRST_COMMENT_CONFIG, ...(firstCmt?.config ?? {}) } },
        growth_alerts: { enabled: Boolean(growth?.enabled), config: { ...DEFAULT_GROWTH_CONFIG, ...(growth?.config ?? {}) } },
        live_chat_bot: { enabled: Boolean(liveBot?.enabled), config: normalizeLiveBotConfig(liveBot?.config) },
      },
    });
  }));

  // ---------- Feature #1: Set Thumbnail (thumbnails.set) ----------
  router.get('/channels/:id/thumbnails/history', asyncHandler(async (req, res) => {
    const uploads = await store.listYouTubeThumbnailUploads(req.params.id, 30);
    const quota = await getQuotaSummary({ store, channelId: req.params.id });
    res.json({ uploads, quota });
  }));

  const thumbBodyParsers = [
    express.raw({ type: ['image/jpeg', 'image/png'], limit: '2mb' }),
    express.json({ limit: '3mb' }),
  ];

  router.post(
    '/channels/:id/videos/:videoId/thumbnail',
    ...thumbBodyParsers,
    asyncHandler(async (req, res) => {
      const ch = await store.getYouTubeChannelById(req.params.id);
      if (!ch) {
        res.status(404).json({ error: 'YouTube channel not found.' });
        return;
      }
      const videoId = extractYouTubeVideoId(req.params.videoId) || req.params.videoId.trim();
      if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
        res.status(400).json({ error: 'Invalid YouTube video ID.' });
        return;
      }

      let imageBuffer: Buffer | null = null;
      let force = false;
      if (Buffer.isBuffer(req.body)) {
        imageBuffer = req.body;
        force = req.query.force === '1' || req.query.force === 'true';
      } else if (req.body && typeof req.body === 'object') {
        const b = req.body as Record<string, unknown>;
        force = b.force === true;
        const dataUrl = typeof b.imageDataUrl === 'string' ? b.imageDataUrl.trim() : '';
        const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
        if (m) {
          imageBuffer = Buffer.from(m[2], 'base64');
        }
      }

      if (!imageBuffer || imageBuffer.length === 0) {
        res.status(400).json({ error: 'Provide a JPEG or PNG image (1280×720, under 2 MB).' });
        return;
      }
      if (imageBuffer.length >= MAX_THUMBNAIL_BYTES) {
        res.status(413).json({
          error: `Thumbnail must be strictly under 2 MB (got ${(imageBuffer.length / (1024 * 1024)).toFixed(2)} MB).`,
        });
        return;
      }

      const info = inspectImageBuffer(imageBuffer);
      if (!info) {
        res.status(400).json({ error: 'File must be a valid JPEG or PNG image.' });
        return;
      }
      if (info.width !== 1280 || info.height !== 720) {
        res.status(400).json({
          error: `Thumbnail must be exactly 1280×720 (got ${info.width}×${info.height}).`,
        });
        return;
      }

      const contentHash = crypto.createHash('sha256').update(imageBuffer).digest('hex');
      if (!force) {
        const recent = await store.listYouTubeThumbnailUploads(ch.id, 30);
        const dup = recent.find((u) => u.videoId === videoId && u.contentHash === contentHash && u.status === 'uploaded');
        if (dup) {
          res.status(409).json({
            error: 'This exact thumbnail was already uploaded to this video.',
            duplicate: true,
            upload: dup,
          });
          return;
        }
      }

      try {
        const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });

        // Verify ownership & Shorts processing status before spending 50 units
        await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'videos.list' });
        const [video] = await ytApi.getVideoDetails(accessToken, [videoId]);
        if (!video) {
          res.status(404).json({ error: 'Video not found on your connected YouTube channel.' });
          return;
        }
        if (video.processingStatus && video.processingStatus !== 'succeeded') {
          res.status(409).json({
            error: `YouTube is still processing this video (${video.processingStatus}). Try again once processing finishes.`,
          });
          return;
        }

        await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'thumbnails.set' });
        const result = await ytApi.uploadThumbnail(accessToken, videoId, imageBuffer, info.mimeType);

        const upload = await store.addYouTubeThumbnailUpload({
          channelId: ch.id,
          videoId,
          sizeBytes: info.sizeBytes,
          mimeType: info.mimeType,
          contentHash,
          status: 'uploaded',
        });
        await store.addYouTubeLog({
          channelId: ch.id,
          commentId: `thumb:${videoId}:${upload.id}`,
          videoId,
          authorName: ch.title,
          incomingText: `Set thumbnail on ${video.title}`,
          matchedRuleName: 'Set Thumbnail',
          replyText: `${info.width}×${info.height} ${(info.sizeBytes / 1024).toFixed(0)} KB`,
          status: 'uploaded',
        });
        const quota = await getQuotaSummary({ store, channelId: ch.id });
        res.json({ uploaded: true, upload, thumbnails: result.thumbnails, quota });
      } catch (err) {
        if (isQuotaApiErr(err)) {
          await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'thumbnails.set' });
        }
        const msg = err instanceof Error ? err.message : 'Failed to upload thumbnail.';
        await store.addYouTubeThumbnailUpload({
          channelId: ch.id,
          videoId,
          sizeBytes: info.sizeBytes,
          mimeType: info.mimeType,
          contentHash,
          status: 'error',
          errorMessage: msg,
        });
        await store.addYouTubeLog({
          channelId: ch.id,
          commentId: `thumb-err:${videoId}:${Date.now()}`,
          videoId,
          authorName: ch.title,
          incomingText: `Set thumbnail failed (${videoId})`,
          matchedRuleName: 'Set Thumbnail',
          status: 'error',
          errorMessage: msg,
        });
        sendYouTubeError(res, err, 'Failed to upload thumbnail.');
      }
    })
  );

  // ---------- Feature #2: Comment Moderation (comments.setModerationStatus) ----------
  router.get('/channels/:id/moderation', asyncHandler(async (req, res) => {
    const setting = await store.getYouTubeFeatureSetting<YouTubeModerationConfig>(req.params.id, 'comment_moderation');
    const actions = await store.listYouTubeModerationActions(req.params.id, 100);
    const quota = await getQuotaSummary({ store, channelId: req.params.id });
    res.json({
      enabled: Boolean(setting?.enabled),
      config: normalizeModerationConfig(setting?.config ?? DEFAULT_MODERATION_CONFIG),
      actions,
      quota,
      liveChatNote: 'Live chat uses a separate API from comments. Handle live stream chat spam inside Live Chat Bot.',
    });
  }));

  router.put('/channels/:id/moderation/settings', asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const existing = await store.getYouTubeFeatureSetting<YouTubeModerationConfig>(req.params.id, 'comment_moderation');
    const enabled = typeof body.enabled === 'boolean' ? body.enabled : Boolean(existing?.enabled);
    const nextCfg = normalizeModerationConfig({
      ...(existing?.config ?? DEFAULT_MODERATION_CONFIG),
      ...(typeof body.config === 'object' && body.config !== null ? (body.config as Partial<YouTubeModerationConfig>) : (body as Partial<YouTubeModerationConfig>)),
    });
    const saved = await store.upsertYouTubeFeatureSetting(req.params.id, 'comment_moderation', enabled, nextCfg);
    res.json({ enabled: saved.enabled, config: saved.config });
  }));

  router.post('/channels/:id/moderation/run', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      const result = await runModerationPass({
        channel: ch,
        store,
        ytApi,
        accessToken,
        isBackground: false,
      });
      const actions = await store.listYouTubeModerationActions(ch.id, 100);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ result, actions, quota });
    } catch (err) {
      sendYouTubeError(res, err, 'Moderation run failed.');
    }
  }));

  router.post('/channels/:id/moderation/:actionId/undo', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const actions = await store.listYouTubeModerationActions(ch.id, 200);
    const action = actions.find((a) => a.id === req.params.actionId);
    if (!action) {
      res.status(404).json({ error: 'Moderation action not found.' });
      return;
    }
    if (action.isDryRun) {
      const updated = await store.markYouTubeModerationUndone(action.id, ch.id);
      res.json({ undone: true, action: updated, dryRun: true });
      return;
    }
    if (action.actionStatus === 'undone') {
      res.status(409).json({ error: 'This action was already undone.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'comments.setModerationStatus' });
      await ytApi.setCommentsModerationStatus(accessToken, [action.commentId], 'published');
      const updated = await store.markYouTubeModerationUndone(action.id, ch.id);
      await store.addYouTubeLog({
        channelId: ch.id,
        commentId: `undo:${action.commentId}`,
        videoId: action.videoId,
        authorName: action.authorName,
        incomingText: action.commentText,
        matchedRuleName: 'Moderation Undo',
        replyText: 'Restored comment to published',
        status: 'undone',
      });
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ undone: true, action: updated, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'comments.setModerationStatus' });
      }
      sendYouTubeError(res, err, 'Failed to undo comment moderation.');
    }
  }));

  // ---------- Feature #3: Title / Description / Tags Optimizer (videos.update) ----------
  router.get('/channels/:id/videos/:videoId/metadata', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const videoId = extractYouTubeVideoId(req.params.videoId) || req.params.videoId.trim();
    if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      res.status(400).json({ error: 'Invalid YouTube video ID.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      const cached = await withYouTubeCache({
        store,
        cacheKey: `yt:meta:${ch.id}:${videoId}`,
        channelId: ch.id,
        ttlMs: 2 * 60 * 1000,
        forceRefresh: req.query.refresh === '1',
        loader: async () => {
          await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'videos.list' });
          const [detail] = await ytApi.getVideoDetails(accessToken, [videoId]);
          if (!detail) throw new YouTubeApiError('Video not found on your channel.', 404);
          return detail;
        },
      });
      const snapshots = await store.listYouTubeVideoSnapshots(ch.id, videoId, 15);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ video: cached.data, snapshots, quota, cached: cached.fromCache });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'videos.list' });
      }
      sendYouTubeError(res, err, 'Failed to load video metadata.');
    }
  }));

  router.post('/channels/:id/videos/:videoId/optimize', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
    const description = typeof body.description === 'string' ? body.description.slice(0, 5000) : '';
    const tags = Array.isArray(body.tags) ? body.tags.map(String) : parseKeywords(body.tags);
    const notes = typeof body.notes === 'string' ? body.notes.slice(0, 300) : '';
    if (!title) {
      res.status(400).json({ error: 'Video title is required.' });
      return;
    }
    if (!imageProvider) {
      res.status(503).json({ error: 'Optimizer service is not initialized.' });
      return;
    }
    const suggestions = await generateVideoOptimization({
      provider: imageProvider,
      title,
      description,
      tags,
      notes,
    });
    res.json({ suggestions });
  }));

  router.put('/channels/:id/videos/:videoId/metadata', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const videoId = extractYouTubeVideoId(req.params.videoId) || req.params.videoId.trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const nextTitle = typeof body.title === 'string' ? body.title.trim() : '';
    if (!nextTitle || nextTitle.length > 100) {
      res.status(400).json({ error: 'Title must be between 1 and 100 characters.' });
      return;
    }
    const nextDesc = typeof body.description === 'string' ? body.description.slice(0, 5000) : undefined;
    const nextTags = body.tags !== undefined
      ? (Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : parseKeywords(body.tags))
      : undefined;

    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      // Always fetch fresh snippet before updating so we preserve categoryId & unchanged fields
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'videos.list' });
      const [current] = await ytApi.getVideoDetails(accessToken, [videoId]);
      if (!current) {
        res.status(404).json({ error: 'Video not found on your channel.' });
        return;
      }

      // Save full pre-edit snapshot for 1-click restore
      await store.addYouTubeVideoSnapshot({
        channelId: ch.id,
        videoId,
        title: current.title,
        description: current.description,
        tags: current.tags,
        categoryId: current.categoryId,
        defaultLanguage: current.defaultLanguage,
        defaultAudioLanguage: current.defaultAudioLanguage,
        rawSnippet: current.rawSnippet,
        source: 'pre_edit',
      });

      const mergedSnippet: Record<string, unknown> = {
        ...current.rawSnippet,
        title: nextTitle,
        categoryId: current.categoryId,
        description: nextDesc !== undefined ? nextDesc : current.description,
        tags: nextTags !== undefined ? nextTags : current.tags,
      };
      // Remove read-only properties rejected by videos.update
      delete mergedSnippet.publishedAt;
      delete mergedSnippet.channelId;
      delete mergedSnippet.channelTitle;
      delete mergedSnippet.thumbnails;
      delete mergedSnippet.liveBroadcastContent;
      delete mergedSnippet.localized;

      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'videos.update' });
      const updated = await ytApi.updateVideoSnippet(accessToken, videoId, mergedSnippet);
      // Invalidate metadata cache
      await store.setYouTubeCache(`yt:meta:${ch.id}:${videoId}`, ch.id, '', 0);
      await store.addYouTubeLog({
        channelId: ch.id,
        commentId: `meta:${videoId}:${Date.now()}`,
        videoId,
        authorName: ch.title,
        incomingText: `Previous title: ${current.title}`,
        matchedRuleName: 'Title/Tags Optimizer',
        replyText: `Updated title: ${nextTitle}`,
        status: 'updated',
      });
      const snapshots = await store.listYouTubeVideoSnapshots(ch.id, videoId, 15);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ updated: true, videoId: updated.id, snippet: updated.snippet, snapshots, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'videos.update' });
      }
      sendYouTubeError(res, err, 'Failed to update video metadata.');
    }
  }));

  router.post('/channels/:id/videos/:videoId/restore/:snapshotId', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const videoId = extractYouTubeVideoId(req.params.videoId) || req.params.videoId.trim();
    const snap = await store.getYouTubeVideoSnapshotById(req.params.snapshotId, ch.id, videoId);
    if (!snap) {
      res.status(404).json({ error: 'Snapshot not found.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'videos.list' });
      const [current] = await ytApi.getVideoDetails(accessToken, [videoId]);
      if (current) {
        await store.addYouTubeVideoSnapshot({
          channelId: ch.id,
          videoId,
          title: current.title,
          description: current.description,
          tags: current.tags,
          categoryId: current.categoryId,
          defaultLanguage: current.defaultLanguage,
          defaultAudioLanguage: current.defaultAudioLanguage,
          rawSnippet: current.rawSnippet,
          source: 'pre_restore',
        });
      }

      const restoreSnippet: Record<string, unknown> = {
        ...snap.rawSnippet,
        title: snap.title,
        description: snap.description,
        tags: snap.tags,
        categoryId: snap.categoryId,
      };
      if (snap.defaultLanguage) restoreSnippet.defaultLanguage = snap.defaultLanguage;
      if (snap.defaultAudioLanguage) restoreSnippet.defaultAudioLanguage = snap.defaultAudioLanguage;
      delete restoreSnippet.publishedAt;
      delete restoreSnippet.channelId;
      delete restoreSnippet.channelTitle;
      delete restoreSnippet.thumbnails;
      delete restoreSnippet.liveBroadcastContent;
      delete restoreSnippet.localized;

      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'videos.update' });
      await ytApi.updateVideoSnippet(accessToken, videoId, restoreSnippet);
      await store.setYouTubeCache(`yt:meta:${ch.id}:${videoId}`, ch.id, '', 0);
      await store.addYouTubeLog({
        channelId: ch.id,
        commentId: `restore:${videoId}:${Date.now()}`,
        videoId,
        authorName: ch.title,
        incomingText: `Restored previous metadata version`,
        matchedRuleName: 'Metadata Restore',
        replyText: snap.title,
        status: 'undone',
      });
      const snapshots = await store.listYouTubeVideoSnapshots(ch.id, videoId, 15);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ restored: true, snapshots, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'videos.update' });
      }
      sendYouTubeError(res, err, 'Failed to restore metadata snapshot.');
    }
  }));

  // ---------- Feature #4: Auto First Comment (commentThreads.insert) ----------
  router.get('/channels/:id/first-comment', asyncHandler(async (req, res) => {
    const setting = await store.getYouTubeFeatureSetting<YouTubeFirstCommentConfig>(req.params.id, 'auto_first_comment');
    const history = await store.listYouTubeFirstComments(req.params.id, 50);
    const quota = await getQuotaSummary({ store, channelId: req.params.id });
    res.json({
      enabled: Boolean(setting?.enabled),
      config: { ...DEFAULT_FIRST_COMMENT_CONFIG, ...(setting?.config ?? {}) },
      history,
      quota,
      pinNote: 'Official YouTube API cannot pin comments automatically. Pin manually in YouTube Studio using the link beside each comment.',
    });
  }));

  router.put('/channels/:id/first-comment/settings', asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const existing = await store.getYouTubeFeatureSetting<YouTubeFirstCommentConfig>(req.params.id, 'auto_first_comment');
    const enabled = typeof body.enabled === 'boolean' ? body.enabled : Boolean(existing?.enabled);
    const templateText = typeof body.templateText === 'string'
      ? body.templateText.trim().slice(0, 1000)
      : (existing?.config?.templateText ?? '');
    if (enabled && !templateText) {
      res.status(400).json({ error: 'Enter a first-comment template before turning this on.' });
      return;
    }
    // Set enabledAt the moment it transitions from OFF -> ON so old uploads are never commented on
    const enabledAt = enabled
      ? (existing?.enabled && existing.config?.enabledAt ? existing.config.enabledAt : Date.now())
      : null;
    const saved = await store.upsertYouTubeFeatureSetting<YouTubeFirstCommentConfig>(
      req.params.id,
      'auto_first_comment',
      enabled,
      { templateText, enabledAt }
    );
    res.json({ enabled: saved.enabled, config: saved.config });
  }));

  router.post('/channels/:id/first-comment/run', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      const result = await runAutoFirstCommentPass({
        channel: ch,
        store,
        ytApi,
        accessToken,
        isBackground: false,
      });
      const history = await store.listYouTubeFirstComments(ch.id, 50);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ result, history, quota });
    } catch (err) {
      sendYouTubeError(res, err, 'Auto first comment run failed.');
    }
  }));

  // ---------- Feature #5: Growth Alerts (videos.list) ----------
  router.get('/channels/:id/growth', asyncHandler(async (req, res) => {
    const setting = await store.getYouTubeFeatureSetting<YouTubeGrowthConfig>(req.params.id, 'growth_alerts');
    const [metrics, alerts, quota] = await Promise.all([
      store.listYouTubeVideoMetrics(req.params.id, 100),
      store.listYouTubeGrowthAlerts(req.params.id, 100),
      getQuotaSummary({ store, channelId: req.params.id }),
    ]);
    res.json({
      enabled: Boolean(setting?.enabled),
      config: { ...DEFAULT_GROWTH_CONFIG, ...(setting?.config ?? {}) },
      metrics,
      alerts,
      quota,
    });
  }));

  router.put('/channels/:id/growth/settings', asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const existing = await store.getYouTubeFeatureSetting<YouTubeGrowthConfig>(req.params.id, 'growth_alerts');
    const enabled = typeof body.enabled === 'boolean' ? body.enabled : Boolean(existing?.enabled);
    const thresholdPct = Number.isFinite(Number(body.thresholdPct))
      ? Math.min(Math.max(Math.floor(Number(body.thresholdPct)), 10), 90)
      : (existing?.config?.thresholdPct ?? DEFAULT_GROWTH_CONFIG.thresholdPct);
    const minBaselineVideos = Number.isFinite(Number(body.minBaselineVideos))
      ? Math.min(Math.max(Math.floor(Number(body.minBaselineVideos)), 2), 20)
      : (existing?.config?.minBaselineVideos ?? DEFAULT_GROWTH_CONFIG.minBaselineVideos);
    const maxVideoAgeDays = Number.isFinite(Number(body.maxVideoAgeDays))
      ? Math.min(Math.max(Math.floor(Number(body.maxVideoAgeDays)), 3), 180)
      : (existing?.config?.maxVideoAgeDays ?? DEFAULT_GROWTH_CONFIG.maxVideoAgeDays);
    const saved = await store.upsertYouTubeFeatureSetting<YouTubeGrowthConfig>(
      req.params.id,
      'growth_alerts',
      enabled,
      { thresholdPct, minBaselineVideos, maxVideoAgeDays }
    );
    res.json({ enabled: saved.enabled, config: saved.config });
  }));

  router.post('/channels/:id/growth/snapshot', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      const result = await runGrowthAlertsPass({
        channel: ch,
        store,
        ytApi,
        accessToken,
        force: true,
        isBackground: false,
      });
      const [metrics, alerts, quota] = await Promise.all([
        store.listYouTubeVideoMetrics(ch.id, 100),
        store.listYouTubeGrowthAlerts(ch.id, 100),
        getQuotaSummary({ store, channelId: ch.id }),
      ]);
      res.json({ result, metrics, alerts, quota });
    } catch (err) {
      sendYouTubeError(res, err, 'Growth snapshot failed.');
    }
  }));

  router.post('/channels/:id/growth/alerts/:alertId/dismiss', asyncHandler(async (req, res) => {
    const updated = await store.dismissYouTubeGrowthAlert(req.params.alertId, req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Growth alert not found.' });
      return;
    }
    res.json({ dismissed: true, alert: updated });
  }));

  // ---------- Feature #6: Live Chat Bot (liveChatMessages) ----------
  router.get('/channels/:id/live-bot', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const [setting, sessions, logs, quota] = await Promise.all([
      store.getYouTubeFeatureSetting<YouTubeLiveBotConfig>(ch.id, 'live_chat_bot'),
      store.listYouTubeLiveBotSessions(ch.id),
      store.listYouTubeLiveBotLogs(ch.id, 100),
      getQuotaSummary({ store, channelId: ch.id }),
    ]);

    let broadcasts: Awaited<ReturnType<YouTubeApiClient['listActiveBroadcasts']>> = [];
    if (req.query.checkLive === '1') {
      try {
        const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
        await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveBroadcasts.list' });
        broadcasts = await ytApi.listActiveBroadcasts(accessToken);
      } catch {
        broadcasts = [];
      }
    }

    res.json({
      enabled: Boolean(setting?.enabled),
      config: normalizeLiveBotConfig(setting?.config ?? DEFAULT_LIVE_BOT_CONFIG),
      sessions,
      logs,
      broadcasts,
      quota,
    });
  }));

  router.put('/channels/:id/live-bot/settings', asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const existing = await store.getYouTubeFeatureSetting<YouTubeLiveBotConfig>(req.params.id, 'live_chat_bot');
    const enabled = typeof body.enabled === 'boolean' ? body.enabled : Boolean(existing?.enabled);
    const merged = normalizeLiveBotConfig({
      ...(existing?.config ?? DEFAULT_LIVE_BOT_CONFIG),
      ...(typeof body.config === 'object' && body.config !== null ? (body.config as Partial<YouTubeLiveBotConfig>) : (body as Partial<YouTubeLiveBotConfig>)),
    });
    const saved = await store.upsertYouTubeFeatureSetting(req.params.id, 'live_chat_bot', enabled, merged);
    res.json({ enabled: saved.enabled, config: saved.config });
  }));

  router.post('/channels/:id/live-bot/sessions/start', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const setting = await store.getYouTubeFeatureSetting<YouTubeLiveBotConfig>(ch.id, 'live_chat_bot');
    if (!setting?.enabled) {
      res.status(400).json({ error: 'Turn on the Live Chat Bot toggle before starting a session.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveBroadcasts.list' });
      const active = await ytApi.listActiveBroadcasts(accessToken);
      const target = active.find((b) => b.liveChatId);
      if (!target?.liveChatId) {
        res.status(404).json({ error: 'No active YouTube Live stream with chat enabled was found on this channel.' });
        return;
      }
      const existing = await store.listYouTubeLiveBotSessions(ch.id, 'running');
      const already = existing.find((s) => s.liveChatId === target.liveChatId);
      if (already) {
        res.json({ session: already, broadcast: target, alreadyRunning: true });
        return;
      }
      const session = await store.createYouTubeLiveBotSession({
        channelId: ch.id,
        broadcastId: target.broadcastId,
        liveChatId: target.liveChatId,
      });
      res.status(201).json({ session, broadcast: target });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'liveBroadcasts.list' });
      }
      sendYouTubeError(res, err, 'Could not start live chat bot session.');
    }
  }));

  router.post('/channels/:id/live-bot/sessions/stop', asyncHandler(async (req, res) => {
    const running = await store.listYouTubeLiveBotSessions(req.params.id, 'running');
    const stopped: typeof running = [];
    for (const s of running) {
      const u = await store.updateYouTubeLiveBotSession(s.id, { status: 'stopped', stoppedAt: Date.now() });
      if (u) stopped.push(u);
    }
    res.json({ stoppedCount: stopped.length, sessions: stopped });
  }));

  router.post('/channels/:id/live-bot/tick', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const running = await store.listYouTubeLiveBotSessions(ch.id, 'running');
    const session = running[0];
    if (!session) {
      res.status(404).json({ error: 'No running live chat session. Start a session while live first.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      const result = await runLiveChatBotTick({
        channel: ch,
        session,
        store,
        ytApi,
        accessToken,
        cooldowns: liveCooldowns,
        isBackground: false,
      });
      const logs = await store.listYouTubeLiveBotLogs(ch.id, 100);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ result, logs, quota });
    } catch (err) {
      sendYouTubeError(res, err, 'Live chat poll failed.');
    }
  }));

  // ---------- Live Studio: Streamlabs-Style Stats, Events, Control & OBS Overlays ----------
  const signOverlay = (channelId: string, widget: string, goal: number): string =>
    crypto
      .createHmac('sha256', config.oauthStateSecret)
      .update(`yt-overlay:${channelId}:${widget}:${goal}`)
      .digest('hex');

  router.get('/channels/:id/live-studio/stats', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      const cached = await withYouTubeCache({
        store,
        cacheKey: `yt:livestudio:stats:${ch.id}`,
        channelId: ch.id,
        ttlMs: 3 * 60 * 1000,
        forceRefresh: force,
        loader: async () => {
          await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'channels.list' });
          const channelStats = await ytApi.getChannelStats(accessToken, ch.channelId);

          await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveBroadcasts.list' });
          const activeBroadcasts = await ytApi.listActiveBroadcasts(accessToken).catch(() => []);
          const active = activeBroadcasts[0] ?? null;

          let liveDetails: {
            concurrentViewers: number | null;
            likes: number;
            comments: number;
            views: number;
            actualStartTime: string | null;
          } | null = null;

          if (active?.broadcastId) {
            await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'videos.list' });
            const [d] = await ytApi.getVideoDetails(accessToken, [active.broadcastId]).catch(() => []);
            if (d) {
              liveDetails = {
                concurrentViewers: d.concurrentViewers ?? null,
                likes: d.likes,
                comments: d.comments,
                views: d.views,
                actualStartTime: d.actualStartTime ?? active.actualStartTime ?? null,
              };
            }
          }

          let pastStreams: Array<{
            id: string;
            title: string;
            thumbnailUrl: string | null;
            publishedAt: string | null;
            views: number;
            likes: number;
            comments: number;
            duration: string | null;
          }> = [];

          try {
            await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'playlistItems.list', units: 1 });
            const grouped = await ytApi.listCategorizedVideos(accessToken, ch.channelId, 20);
            const liveIds = grouped.lives.map((v) => v.id);
            if (liveIds.length > 0) {
              await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'videos.list' });
              const details = await ytApi.getVideoDetails(accessToken, liveIds);
              pastStreams = details.map((d) => ({
                id: d.id,
                title: d.title,
                thumbnailUrl: d.thumbnailUrl,
                publishedAt: d.actualStartTime || d.publishedAt,
                views: d.views,
                likes: d.likes,
                comments: d.comments,
                duration: d.duration,
              }));
            }
          } catch {
            pastStreams = [];
          }

          return { channelStats, activeBroadcast: active, liveDetails, pastStreams };
        },
      });
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ ...cached.data, cached: cached.fromCache, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'channels.list' });
      }
      sendYouTubeError(res, err, 'Could not load Live Studio stats.');
    }
  }));

  router.get('/channels/:id/live-studio/events', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      const cached = await withYouTubeCache({
        store,
        cacheKey: `yt:livestudio:events:${ch.id}`,
        channelId: ch.id,
        ttlMs: 60 * 1000,
        forceRefresh: force,
        loader: async () => {
          await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'superChatEvents.list' });
          const superChats = await ytApi.listSuperChatEvents(accessToken, 25);

          await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'commentThreads.list' });
          const comments = await ytApi.listRecentComments(accessToken, ch.channelId, 20).catch(() => []);

          let chatMessages: Awaited<ReturnType<YouTubeApiClient['listLiveChatMessages']>>['items'] = [];
          let activeLiveChatId: string | null = null;
          await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveBroadcasts.list' });
          const active = await ytApi.listActiveBroadcasts(accessToken).catch(() => []);
          if (active[0]?.liveChatId) {
            activeLiveChatId = active[0].liveChatId;
            await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveChatMessages.list' });
            const chat = await ytApi.listLiveChatMessages(accessToken, activeLiveChatId).catch(() => ({
              items: [],
              nextPageToken: null,
              pollingIntervalMillis: 10000,
            }));
            chatMessages = chat.items.slice(-30).reverse();
          }
          return { superChats, comments, chatMessages, activeLiveChatId };
        },
      });
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ ...cached.data, cached: cached.fromCache, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'superChatEvents.list' });
      }
      sendYouTubeError(res, err, 'Could not load recent live events.');
    }
  }));

  router.put('/channels/:id/live-studio/broadcast/:broadcastId', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description : '';
    if (!title || title.length > 100) {
      res.status(400).json({ error: 'Stream title must be between 1 and 100 characters.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveBroadcasts.list' });
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveBroadcasts.update' });
      const updated = await ytApi.updateLiveBroadcast(accessToken, req.params.broadcastId, { title, description });
      await store.setYouTubeCache(`yt:livestudio:stats:${ch.id}`, ch.id, '', 0);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ updated, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'liveBroadcasts.update' });
      }
      sendYouTubeError(res, err, 'Could not update stream details.');
    }
  }));

  router.post('/channels/:id/live-studio/broadcast/:broadcastId/transition', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const status = req.body?.status;
    if (status !== 'testing' && status !== 'live' && status !== 'complete') {
      res.status(400).json({ error: 'Invalid broadcast status.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveBroadcasts.transition' });
      const transitioned = await ytApi.transitionLiveBroadcast(accessToken, req.params.broadcastId, status);
      await store.setYouTubeCache(`yt:livestudio:stats:${ch.id}`, ch.id, '', 0);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ transitioned, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'liveBroadcasts.transition' });
      }
      sendYouTubeError(res, err, 'Could not change stream status.');
    }
  }));

  router.post('/channels/:id/live-studio/chat/send', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const liveChatId = typeof req.body?.liveChatId === 'string' ? req.body.liveChatId.trim() : '';
    const messageText = typeof req.body?.messageText === 'string' ? req.body.messageText.trim() : '';
    if (!liveChatId || !messageText) {
      res.status(400).json({ error: 'Live chat ID and message text are required.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveChatMessages.insert' });
      const sent = await ytApi.sendLiveChatMessage(accessToken, liveChatId, messageText.slice(0, 200));
      await store.setYouTubeCache(`yt:livestudio:events:${ch.id}`, ch.id, '', 0);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ sent, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'liveChatMessages.insert' });
      }
      sendYouTubeError(res, err, 'Could not send chat message.');
    }
  }));

  router.delete('/channels/:id/live-studio/chat/:messageId', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveChatMessages.delete' });
      await ytApi.deleteLiveChatMessage(accessToken, req.params.messageId);
      await store.setYouTubeCache(`yt:livestudio:events:${ch.id}`, ch.id, '', 0);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ deleted: true, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'liveChatMessages.delete' });
      }
      sendYouTubeError(res, err, 'Could not delete chat message.');
    }
  }));

  router.post('/channels/:id/live-studio/chat/ban', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const liveChatId = typeof req.body?.liveChatId === 'string' ? req.body.liveChatId.trim() : '';
    const authorChannelId = typeof req.body?.authorChannelId === 'string' ? req.body.authorChannelId.trim() : '';
    const banType = req.body?.banType === 'permanent' ? 'permanent' : 'temporary';
    if (!liveChatId || !authorChannelId) {
      res.status(400).json({ error: 'Live chat ID and user channel ID are required.' });
      return;
    }
    if (authorChannelId === ch.channelId) {
      res.status(400).json({ error: 'You cannot ban your own channel.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveChatBans.insert' });
      const ban = await ytApi.banLiveChatUser(accessToken, liveChatId, authorChannelId, banType, 300);
      const quota = await getQuotaSummary({ store, channelId: ch.id });
      res.json({ banned: true, ban, quota });
    } catch (err) {
      if (isQuotaApiErr(err)) {
        await markQuotaExhaustedForToday({ store, channelId: ch.id, endpoint: 'liveChatBans.insert' });
      }
      sendYouTubeError(res, err, 'Could not ban user.');
    }
  }));

  router.get('/channels/:id/live-studio/overlays', asyncHandler(async (req, res) => {
    const goalRaw = Number(req.query.goal ?? 1000);
    const goal = Number.isFinite(goalRaw) ? Math.min(Math.max(Math.floor(goalRaw), 10), 100_000_000) : 1000;
    const base = `${config.publicBaseUrl}/overlay-yt.html`;
    const mk = (widget: string, withGoal = false) => {
      const sig = withGoal
        ? signOverlay(req.params.id, widget, goal)
        : crypto.createHmac('sha256', config.oauthStateSecret).update(`yt-overlay:${req.params.id}:${widget}`).digest('hex');
      const qs = new URLSearchParams({ channel: req.params.id, widget, ...(withGoal ? { goal: String(goal) } : {}), sig });
      return `${base}?${qs.toString()}`;
    };
    const urls: Record<string, string> = {};
    for (const w of WIDGET_CATALOG) {
      urls[w.id] = mk(w.id, w.id === 'subgoal');
    }
    urls.superchats = mk('superchats', false);
    res.json({ goal, urls });
  }));

  // ---------- Full Streamlabs-style Alert Box, 15 Widgets & 6 Original Themes ----------
  router.get('/channels/:id/live-studio/config', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const [abRow, wRow] = await Promise.all([
      store.getYouTubeFeatureSetting<AlertBoxConfig>(ch.id, 'alert_box'),
      store.getYouTubeFeatureSetting<LiveWidgetsConfig>(ch.id, 'live_widgets'),
    ]);
    const alertBox = normalizeAlertBoxConfig(abRow?.config ?? getDefaultAlertBoxConfig());
    const widgets = mergeWidgetsConfig(wRow?.config ?? getDefaultWidgetsConfig());
    const base = `${config.publicBaseUrl}/overlay-yt.html`;
    const overlayUrls: Record<string, string> = {};
    for (const w of WIDGET_CATALOG) {
      const sig = crypto.createHmac('sha256', config.oauthStateSecret).update(`yt-overlay:${ch.id}:${w.id}`).digest('hex');
      overlayUrls[w.id] = `${base}?channel=${encodeURIComponent(ch.id)}&widget=${encodeURIComponent(w.id)}&sig=${sig}`;
    }
    res.json({
      alertBox,
      widgets,
      themes: THEME_PRESETS,
      catalog: WIDGET_CATALOG,
      overlayUrls,
    });
  }));

  router.put('/channels/:id/live-studio/alert-box', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const existing = await store.getYouTubeFeatureSetting<AlertBoxConfig>(ch.id, 'alert_box');
    const prev = normalizeAlertBoxConfig(existing?.config);
    const body = (req.body ?? {}) as Partial<AlertBoxConfig>;
    const normalized = normalizeAlertBoxConfig({
      ...prev,
      ...body,
      events: {
        ...prev.events,
        ...(body.events ?? {}),
      },
      lastTestEvent: prev.lastTestEvent,
    });
    const saved = await store.upsertYouTubeFeatureSetting(ch.id, 'alert_box', true, normalized);
    res.json({ alertBox: saved.config });
  }));

  router.post('/channels/:id/live-studio/alert-box/test', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const validEvents = new Set<AlertEventKey>(['subscribers', 'members', 'superchats', 'superstickers', 'tips', 'custom']);
    const eventKey = validEvents.has(req.body?.eventKey) ? (req.body.eventKey as AlertEventKey) : 'subscribers';
    const existing = await store.getYouTubeFeatureSetting<AlertBoxConfig>(ch.id, 'alert_box');
    const prev = normalizeAlertBoxConfig(existing?.config);
    const defaultAmounts: Record<AlertEventKey, string> = {
      subscribers: '',
      members: 'Tier 1',
      superchats: '₹500',
      superstickers: '₹100',
      tips: '₹250',
      custom: 'Live Reward',
    };
    const testEvent = {
      id: `test_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      eventKey,
      name: typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim().slice(0, 48) : 'PranavFan',
      amount: typeof req.body?.amount === 'string' && req.body.amount.trim() ? req.body.amount.trim().slice(0, 32) : defaultAmounts[eventKey],
      message: typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 180) : 'Awesome stream! Keep going!',
      createdAt: Date.now(),
    };
    const next = { ...prev, lastTestEvent: testEvent };
    await store.upsertYouTubeFeatureSetting(ch.id, 'alert_box', true, next);
    res.json({ triggered: true, testEvent, alertBox: next });
  }));

  router.put('/channels/:id/live-studio/widgets/:widgetId', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const widgetId = req.params.widgetId as LiveWidgetId;
    if (!VALID_WIDGET_IDS.has(widgetId) || widgetId === 'alertbox') {
      res.status(400).json({ error: 'Invalid widget ID.' });
      return;
    }
    const existing = await store.getYouTubeFeatureSetting<LiveWidgetsConfig>(ch.id, 'live_widgets');
    const all = mergeWidgetsConfig(existing?.config);
    const incoming = (req.body ?? {}) as Record<string, unknown>;
    all[widgetId] = { ...all[widgetId], ...incoming };
    const saved = await store.upsertYouTubeFeatureSetting(ch.id, 'live_widgets', true, all);
    res.json({ widgetId, config: saved.config[widgetId], widgets: saved.config });
  }));

  router.post('/channels/:id/live-studio/theme', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const themeId = typeof req.body?.themeId === 'string' ? req.body.themeId.trim() : 'flect-orange';
    const [abRow, wRow] = await Promise.all([
      store.getYouTubeFeatureSetting<AlertBoxConfig>(ch.id, 'alert_box'),
      store.getYouTubeFeatureSetting<LiveWidgetsConfig>(ch.id, 'live_widgets'),
    ]);
    const applied = applyThemeToConfigs(
      themeId,
      normalizeAlertBoxConfig(abRow?.config),
      mergeWidgetsConfig(wRow?.config)
    );
    await Promise.all([
      store.upsertYouTubeFeatureSetting(ch.id, 'alert_box', true, applied.alertBox),
      store.upsertYouTubeFeatureSetting(ch.id, 'live_widgets', true, applied.widgets),
    ]);
    res.json({ applied: true, theme: applied.theme, alertBox: applied.alertBox, widgets: applied.widgets });
  }));

  return router;
}
