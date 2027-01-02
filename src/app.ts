import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import path from 'node:path';
import {
  ThumbnailImageProvider,
  ThumbnailImageProviderError,
  parseReferenceFrames,
  parseSafeDataUrl,
} from './services/imageProvider';
import { ThumbnailRateLimiter } from './services/rateLimit';
import {
  analyzeFramesAndTitle,
  buildFallbackAnalysis,
  buildStrictGamingArtPrompt,
  type FrameAnalysis,
} from './services/thumbnailAgent';
import type { AppConfig } from './config';
import { parseCookies, parseEncryptionKey, timingSafeStringEqual, verifySessionToken } from './crypto';
import {
  VALID_WIDGET_IDS,
  mergeWidgetsConfig,
  normalizeAlertBoxConfig,
  type AlertBoxConfig,
  type LiveWidgetId,
  type LiveWidgetsConfig,
} from './services/liveWidgets';
import { consumeQuotaOrThrow, withYouTubeCache } from './services/youtubeQuota';
import { getValidAccountToken } from './services/tokenRefresher';
import { getValidYouTubeToken } from './services/youtubePoller';
import { createStore, type AutomationStore } from './db';
import { createApiRouter } from './routes/api';
import { createAuthRouter } from './routes/auth';
import { createLegalRouter } from './routes/legal';
import { createWebhookRouter, type RawBodyRequest } from './routes/webhook';
import { createYouTubeApiRouter, createYouTubeAuthRouter } from './routes/youtube';
import { InstagramApiClient } from './services/instagramApi';
import { YouTubeApiClient } from './services/youtubeApi';

export interface AppContext {
  app: Express;
  config: AppConfig;
  store: AutomationStore;
  igApi: InstagramApiClient;
  ytApi: YouTubeApiClient;
  encryptionKey: Buffer | null;
}

export function createApp(options: {
  config: AppConfig;
  store?: AutomationStore;
  igApi?: InstagramApiClient;
  ytApi?: YouTubeApiClient;
  fetchImpl?: typeof fetch;
}): AppContext {
  const { config } = options;
  const encryptionKey = parseEncryptionKey(config.tokenEncryptionKey);
  const store = options.store ?? createStore(config);
  const igApi =
    options.igApi ??
    new InstagramApiClient({
      authMode: config.authMode,
      appId: config.instagramAppId,
      appSecret: config.instagramAppSecret,
      metaConfigId: config.metaConfigId,
      redirectUri: config.instagramRedirectUri,
      graphApiVersion: config.graphApiVersion,
      fetchImpl: options.fetchImpl,
    });
  const ytApi =
    options.ytApi ??
    new YouTubeApiClient({
      clientId: config.googleClientId,
      clientSecret: config.googleClientSecret,
      redirectUri: config.googleRedirectUri,
      fetchImpl: options.fetchImpl,
    });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(express.urlencoded({ extended: false }));
  const globalJsonParser = express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = buf;
    },
  });
  app.use((req: Request, res: Response, next: express.NextFunction) => {
    // Route-specific parser handles up to 2 MB binary / 3 MB data-URL thumbnail uploads
    if (req.method === 'POST' && /^\/api\/youtube\/channels\/[^/]+\/videos\/[^/]+\/thumbnail$/.test(req.path)) {
      next();
      return;
    }
    globalJsonParser(req, res, next);
  });

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: Date.now() });
  });

  app.use('/', createLegalRouter({ config, store }));
  app.use('/auth', createAuthRouter({ config, store, igApi, encryptionKey }));
  app.use('/auth', createYouTubeAuthRouter({ config, store, ytApi, encryptionKey }));
  app.use('/webhook', createWebhookRouter({ config, store, igApi, encryptionKey }));
  // Public Instagram profile preview (official Graph API business_discovery; cached 5 min)
  const lookupCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();
  app.get('/api/public/ig-lookup', async (req: Request, res: Response) => {
    const rawUser = typeof req.query.username === 'string' ? req.query.username : '';
    const username = rawUser.trim().replace(/^@+/, '').toLowerCase();
    if (!/^[a-zA-Z0-9._]{1,30}$/.test(username)) {
      res.status(400).json({ found: false, error: 'Invalid Instagram username.' });
      return;
    }

    const cached = lookupCache.get(username);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    try {
      const accounts = await store.listAccounts();
      const lookupAcc =
        accounts.find((a) => a.username.toLowerCase() === username) ||
        accounts.find((a) => a.authMode === 'unified' && a.isActive) ||
        accounts[0];
      if (!lookupAcc) {
        res.json({ found: false });
        return;
      }

      const { accessToken } = await getValidAccountToken({
        account: lookupAcc,
        store,
        igApi,
        encryptionKey,
      });

      const summary = await igApi.getPublicProfileSummary({
        igUserId: lookupAcc.igUserId,
        targetUsername: username,
        ownUsername: lookupAcc.username,
        accessToken,
        authMode: lookupAcc.authMode,
      });

      const payload = summary ? { found: true, profile: summary } : { found: false };
      if (lookupCache.size > 300) lookupCache.clear();
      lookupCache.set(username, { expiresAt: Date.now() + 5 * 60 * 1000, payload });
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[ig-lookup] Failed for @${username}: ${msg.slice(0, 220)}`);
      res.json({ found: false });
    }
  });

  // Suggested accounts strictly scoped to the caller's own session cookie (no cross-tenant leakage)
  app.get('/api/public/ig-suggested', async (req: Request, res: Response) => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const session = verifySessionToken(cookies.ig_session ?? '', config.oauthStateSecret);
      if (!session || session.accountIds.length === 0) {
        res.json({ accounts: [] });
        return;
      }
      const allowed = new Set(session.accountIds);
      const all = await store.listAccounts();
      const mine = all.filter((a) => allowed.has(a.id)).slice(0, 5);
      const out = await Promise.all(
        mine.map(async (acc) => {
          try {
            const { accessToken } = await getValidAccountToken({
              account: acc,
              store,
              igApi,
              encryptionKey,
            });
            const summary = await igApi.getPublicProfileSummary({
              igUserId: acc.igUserId,
              targetUsername: acc.username,
              ownUsername: acc.username,
              accessToken,
              authMode: acc.authMode,
            });
            return (
              summary ?? {
                username: acc.username,
                name: null,
                profilePictureUrl: null,
                followersCount: null,
                mediaCount: null,
              }
            );
          } catch {
            return {
              username: acc.username,
              name: null,
              profilePictureUrl: null,
              followersCount: null,
              mediaCount: null,
            };
          }
        })
      );
      res.json({ accounts: out });
    } catch {
      res.json({ accounts: [] });
    }
  });

  // Public YouTube channel preview (official YouTube Data API v3; cached 5 min)
  const ytLookupCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();
  app.get('/api/public/yt-lookup', async (req: Request, res: Response) => {
    const rawHandle = typeof req.query.handle === 'string' ? req.query.handle : '';
    const clean = rawHandle.trim().replace(/^@+/, '');
    if (!/^[a-zA-Z0-9._-]{2,60}$/.test(clean)) {
      res.status(400).json({ found: false, error: 'Invalid YouTube handle.' });
      return;
    }

    const cacheKey = clean.toLowerCase();
    const cached = ytLookupCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    try {
      const channels = await store.listYouTubeChannels();
      const lookupCh =
        channels.find((c) => (c.handle || '').replace(/^@+/, '').toLowerCase() === cacheKey) ||
        channels.find((c) => c.isActive) ||
        channels[0];
      if (!lookupCh) {
        res.json({ found: false });
        return;
      }

      const accessToken = await getValidYouTubeToken({
        channel: lookupCh,
        store,
        ytApi,
        encryptionKey,
        now: Date.now(),
      });

      const summary = await ytApi.getPublicChannelSummary(accessToken, clean);
      const payload = summary ? { found: true, channel: summary } : { found: false };
      if (ytLookupCache.size > 300) ytLookupCache.clear();
      ytLookupCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000, payload });
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[yt-lookup] Failed for @${clean}: ${msg.slice(0, 220)}`);
      res.json({ found: false });
    }
  });

  // Multi-channel YouTube search (cached 30 min to protect YouTube Data API quota)
  const ytSearchCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();
  app.get('/api/public/yt-search', async (req: Request, res: Response) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
    const clean = rawQ.trim().replace(/^@+/, '');
    if (clean.length < 2 || clean.length > 60) {
      res.status(400).json({ channels: [], error: 'Enter at least 2 characters.' });
      return;
    }

    const cacheKey = clean.toLowerCase();
    const cached = ytSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    try {
      const channels = await store.listYouTubeChannels();
      const lookupCh = channels.find((c) => c.isActive) || channels[0];
      if (!lookupCh) {
        res.json({ channels: [] });
        return;
      }
      const accessToken = await getValidYouTubeToken({
        channel: lookupCh,
        store,
        ytApi,
        encryptionKey,
        now: Date.now(),
      });
      const found = await ytApi.searchChannels(accessToken, clean, 6);
      const payload = { channels: found };
      if (ytSearchCache.size > 200) ytSearchCache.clear();
      ytSearchCache.set(cacheKey, { expiresAt: Date.now() + 30 * 60 * 1000, payload });
      res.json(payload);
    } catch {
      res.json({ channels: [] });
    }
  });

  // Suggested YouTube channels strictly scoped to the caller's own yt_session cookie
  app.get('/api/public/yt-suggested', async (req: Request, res: Response) => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const session = verifySessionToken(cookies.yt_session ?? '', config.oauthStateSecret);
      if (!session || session.accountIds.length === 0) {
        res.json({ channels: [] });
        return;
      }
      const allowed = new Set(session.accountIds);
      const all = await store.listYouTubeChannels();
      const mine = all.filter((c) => allowed.has(c.id)).slice(0, 5);
      const out = await Promise.all(
        mine.map(async (ch) => {
          try {
            const accessToken = await getValidYouTubeToken({
              channel: ch,
              store,
              ytApi,
              encryptionKey,
              now: Date.now(),
            });
            const summary = await ytApi.getPublicChannelSummary(accessToken, ch.handle || ch.channelId);
            return (
              summary ?? {
                title: ch.title,
                handle: ch.handle,
                thumbnailUrl: null,
                subscriberCount: null,
                videoCount: null,
              }
            );
          } catch {
            return {
              title: ch.title,
              handle: ch.handle,
              thumbnailUrl: null,
              subscriberCount: null,
              videoCount: null,
            };
          }
        })
      );
      res.json({ channels: out });
    } catch {
      res.json({ channels: [] });
    }
  });

  // Safe image proxy strictly allowlisted to official YouTube & Instagram/Meta CDNs for Thumbnail Studio canvas export
  const ALLOWED_PROXY_HOSTS = new Set([
    'i.ytimg.com',
    'img.youtube.com',
    'yt3.ggpht.com',
    'yt3.googleusercontent.com',
  ]);
  const isAllowedMediaHost = (host: string): boolean => {
    const h = host.toLowerCase();
    return (
      ALLOWED_PROXY_HOSTS.has(h) ||
      h.endsWith('.cdninstagram.com') ||
      h.endsWith('.fbcdn.net')
    );
  };

  app.get('/api/media/proxy', async (req: Request, res: Response) => {
    const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!raw) {
      res.status(400).json({ error: 'Missing url parameter.' });
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      res.status(400).json({ error: 'Invalid URL.' });
      return;
    }
    if (parsed.protocol !== 'https:' || !isAllowedMediaHost(parsed.hostname)) {
      res.status(403).json({ error: 'Host not allowed for media proxy.' });
      return;
    }
    try {
      const fetchFn = options.fetchImpl ?? fetch;
      const upstream = await fetchFn(parsed.toString(), {
        method: 'GET',
        headers: { 'User-Agent': 'FLECT-ThumbnailStudio/1.0' },
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Could not fetch remote thumbnail.' });
        return;
      }
      const ctype = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ctype.startsWith('image/')) {
        res.status(415).json({ error: 'Remote resource is not an image.' });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength > 8 * 1024 * 1024) {
        res.status(413).json({ error: 'Image too large.' });
        return;
      }
      res.setHeader('Content-Type', ctype);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.status(200).send(buf);
    } catch {
      res.status(502).json({ error: 'Failed to load remote thumbnail.' });
    }
  });

  const imageProvider = new ThumbnailImageProvider(
    {
      imageProvider: config.imageProvider,
      geminiApiKey: config.geminiApiKey,
      geminiImageModel: config.geminiImageModel,
      geminiTextModel: config.geminiTextModel,
      openaiApiKey: config.openaiApiKey,
      openaiImageModel: config.openaiImageModel,
      openaiTextModel: config.openaiTextModel,
      cloudflareAccountId: config.cloudflareAccountId,
      cloudflareApiToken: config.cloudflareApiToken,
      cloudflareImageModel: config.cloudflareImageModel,
      muapiApiKey: config.muapiApiKey,
      muapiImageModel: config.muapiImageModel,
      customImageApiUrl: config.thumbnailApiUrl || config.customImageApiUrl,
      customImageApiKey: config.thumbnailApiKey || config.customImageApiKey,
    },
    options.fetchImpl ?? fetch
  );
  const thumbLimiter = new ThumbnailRateLimiter(
    config.thumbnailDailyLimit ?? 3,
    config.thumbnailBurstLimit ?? 3
  );

  const resolveThumbUserKey = (req: Request): string | null => {
    const cookies = parseCookies(req.headers.cookie);
    const igSess = verifySessionToken(cookies.ig_session ?? '', config.oauthStateSecret);
    const ytSess = verifySessionToken(cookies.yt_session ?? '', config.oauthStateSecret);
    const adminHdr = req.header('x-api-key') || '';
    if (config.adminApiKey && adminHdr && adminHdr === config.adminApiKey) {
      return 'admin';
    }
    if (ytSess && ytSess.accountIds.length > 0) {
      return `yt:${ytSess.accountIds[0]}`;
    }
    if (igSess && igSess.accountIds.length > 0) {
      return `ig:${igSess.accountIds[0]}`;
    }
    return null;
  };

  // Lightweight availability & quota check (never exposes provider names, keys, or model details)
  app.get('/api/thumbnails/status', (req: Request, res: Response) => {
    const userKey = resolveThumbUserKey(req);
    const q = userKey ? thumbLimiter.status(userKey) : null;
    res.json({
      configured: imageProvider.isConfigured(),
      authenticated: Boolean(userKey),
      limit: q?.limit ?? config.thumbnailDailyLimit ?? 3,
      remaining: q?.remaining ?? config.thumbnailDailyLimit ?? 3,
      resetInSec: q?.resetInSec ?? 0,
    });
  });

  // Stage 1: Analyze 3–5 strong reference frames + title -> game, hero, mood, 3 hooks & 4 distinct concepts
  app.post('/api/thumbnails/analyze', async (req: Request, res: Response) => {
    const userKey = resolveThumbUserKey(req);
    if (!userKey) {
      res.status(401).json({ error: 'Please sign in to analyze frames and generate thumbnails.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === 'string'
      ? body.title.trim().slice(0, 180)
      : typeof body.topic === 'string'
        ? body.topic.trim().slice(0, 180)
        : '';
    if (!title || title.length < 2) {
      res.status(400).json({ error: 'Enter a video title or pick a YouTube video first.' });
      return;
    }
    const format: '16:9' | '9:16' = body.format === '9:16' ? '9:16' : '16:9';
    const referenceFrames = parseReferenceFrames(body.referenceFrames, 5);

    const result = await analyzeFramesAndTitle({
      provider: imageProvider,
      title,
      format,
      referenceFrames,
    });
    res.json({
      analysis: result.analysis,
      hooks: result.hooks,
      concepts: result.concepts,
      activeConcept: result.concepts[0],
      mode: result.mode,
    });
  });

  // Backward-compatible concepts alias
  app.post('/api/thumbnails/concepts', async (req: Request, res: Response) => {
    const userKey = resolveThumbUserKey(req);
    if (!userKey) {
      res.status(401).json({ error: 'Please sign in to generate thumbnail concepts.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 180) : '';
    if (!topic || topic.length < 2) {
      res.status(400).json({ error: 'Enter a video title or topic first.' });
      return;
    }
    const format: '16:9' | '9:16' = body.format === '9:16' ? '9:16' : '16:9';
    const result = await analyzeFramesAndTitle({
      provider: imageProvider,
      title: topic,
      format,
      referenceFrames: parseReferenceFrames(body.referenceFrames, 5),
    });
    res.json({
      analysis: result.analysis,
      hooks: result.hooks,
      concepts: result.concepts,
      mode: result.mode,
    });
  });

  // Stage 2: Generate a repainted cinematic thumbnail from 3–5 reference frames (rate-limited per user)
  app.post('/api/thumbnails/generate', async (req: Request, res: Response) => {
    const userKey = resolveThumbUserKey(req);
    if (!userKey) {
      res.status(401).json({ error: 'Please sign in to generate AI thumbnails.' });
      return;
    }

    if (!imageProvider.isConfigured()) {
      res.status(503).json({
        error:
          'AI thumbnail generation is not active on this server yet. Add your server image generation key in Vercel and redeploy.',
      });
      return;
    }

    const quota = thumbLimiter.status(userKey);
    if (!quota.allowed) {
      res.status(429).json({
        error: quota.reason || 'Generation limit reached. Please try again later.',
        remaining: quota.remaining,
        limit: quota.limit,
        resetInSec: quota.resetInSec,
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawConceptPrompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 800) : '';
    if (!rawConceptPrompt || rawConceptPrompt.length < 4) {
      res.status(400).json({ error: 'Missing scene concept prompt. Analyze your frames first.' });
      return;
    }

    const format: '16:9' | '9:16' = body.format === '9:16' ? '9:16' : '16:9';
    const textSide: 'left' | 'right' = body.textSide === 'right' ? 'right' : 'left';
    const editInstruction = typeof body.editInstruction === 'string' ? body.editInstruction.trim().slice(0, 260) : '';
    const style = typeof body.style === 'string' ? body.style : 'bold-creator';

    // Accept 3–5 referenceFrames (and legacy single referenceImageDataUrl)
    let referenceFrames = parseReferenceFrames(body.referenceFrames, 5);
    if (referenceFrames.length === 0 && body.referenceImageDataUrl) {
      const single = parseSafeDataUrl(body.referenceImageDataUrl);
      if (single) referenceFrames = [single];
    }

    const rawA = (body.analysis ?? {}) as Record<string, unknown>;
    const fallbackA = buildFallbackAnalysis(rawConceptPrompt).analysis;
    const analysis: Partial<FrameAnalysis> = {
      game: typeof rawA.game === 'string' ? rawA.game.slice(0, 60) : fallbackA.game,
      mainCharacter: typeof rawA.mainCharacter === 'string' ? rawA.mainCharacter.slice(0, 260) : undefined,
      mood: typeof rawA.mood === 'string' ? rawA.mood.slice(0, 80) : undefined,
    };

    const fullPrompt = buildStrictGamingArtPrompt({
      conceptPrompt: rawConceptPrompt,
      analysis,
      format,
      textSide,
      editInstruction,
    });

    try {
      const result = await imageProvider.generateImage({
        prompt: fullPrompt,
        format,
        referenceFrames,
        style,
      });
      const updated = thumbLimiter.consume(userKey);
      res.json({
        imageDataUrl: result.imageDataUrl,
        remaining: updated.remaining,
        limit: updated.limit,
      });
    } catch (err) {
      if (err instanceof ThumbnailImageProviderError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Thumbnail generation failed. Please try again.' });
    }
  });

  // Signed read-only OBS Browser Source overlay data endpoint (supports all 15 widgets, zero login cookies, zero write access)
  app.get('/api/public/yt-overlay', async (req: Request, res: Response) => {
    const channelId = typeof req.query.channel === 'string' ? req.query.channel.trim() : '';
    const widget = typeof req.query.widget === 'string' ? req.query.widget.trim() : 'viewers';
    const sig = typeof req.query.sig === 'string' ? req.query.sig.trim() : '';
    const goalRaw = Number(req.query.goal ?? 1000);
    const goal = Number.isFinite(goalRaw) ? Math.min(Math.max(Math.floor(goalRaw), 10), 100_000_000) : 1000;
    const isValidWidget = widget === 'superchats' || VALID_WIDGET_IDS.has(widget as LiveWidgetId);
    if (!channelId || !isValidWidget || !sig) {
      res.status(400).json({ error: 'Invalid overlay parameters.' });
      return;
    }
    const expectedNew = crypto
      .createHmac('sha256', config.oauthStateSecret)
      .update(`yt-overlay:${channelId}:${widget}`)
      .digest('hex');
    const expectedLegacy = crypto
      .createHmac('sha256', config.oauthStateSecret)
      .update(`yt-overlay:${channelId}:${widget}:${goal}`)
      .digest('hex');
    if (!timingSafeStringEqual(sig, expectedNew) && !timingSafeStringEqual(sig, expectedLegacy)) {
      res.status(403).json({ error: 'Invalid overlay signature.' });
      return;
    }
    try {
      const ch = await store.getYouTubeChannelById(channelId);
      if (!ch) {
        res.status(404).json({ error: 'Channel not found.' });
        return;
      }

      // Config-only / interactive widgets consume ZERO YouTube API quota
      if (widget === 'alertbox') {
        const abRow = await store.getYouTubeFeatureSetting<AlertBoxConfig>(ch.id, 'alert_box');
        const alertBox = normalizeAlertBoxConfig(abRow?.config);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ widget, title: ch.title, alertBox });
        return;
      }

      const wRow = await store.getYouTubeFeatureSetting<LiveWidgetsConfig>(ch.id, 'live_widgets');
      const allWidgets = mergeWidgetsConfig(wRow?.config);
      const widgetConfig = allWidgets[widget] || {};

      if (['chathighlight', 'scgoal', 'membergoal', 'poll', 'jar', 'wheel', 'boss', 'credits', 'banner'].includes(widget)) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({ widget, title: ch.title, config: widgetConfig });
        return;
      }

      const accessToken = await getValidYouTubeToken({ channel: ch, store, ytApi, encryptionKey, now: Date.now() });
      const data = await withYouTubeCache({
        store,
        cacheKey: `yt:overlay:${ch.id}:${widget}`,
        channelId: ch.id,
        ttlMs: 45 * 1000,
        loader: async () => {
          if (widget === 'subgoal') {
            await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'channels.list', isBackground: true });
            const st = await ytApi.getChannelStats(accessToken, ch.channelId);
            return { title: st?.title || ch.title, subscriberCount: st?.subscriberCount ?? 0, hidden: Boolean(st?.hiddenSubscriberCount) };
          }
          if (widget === 'superchats' || widget === 'ticker') {
            await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'superChatEvents.list', isBackground: true });
            const items = await ytApi.listSuperChatEvents(accessToken, 8);
            return { title: ch.title, superChats: items.map((s) => ({ name: s.supporterName, amount: s.displayString, text: s.commentText, createdAt: s.createdAt })) };
          }
          if (widget === 'eventlist') {
            await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'superChatEvents.list', isBackground: true });
            const sc = await ytApi.listSuperChatEvents(accessToken, 6);
            await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'commentThreads.list', isBackground: true });
            const cm = await ytApi.listRecentComments(accessToken, ch.channelId, 6).catch(() => []);
            const events = [
              ...sc.map((s) => ({ kind: 'superchat', name: s.supporterName, badge: s.displayString || 'Super Chat', text: s.commentText, ts: Date.parse(s.createdAt) || 0 })),
              ...cm.map((c) => ({ kind: 'comment', name: c.authorName, badge: 'Comment', text: c.text, ts: c.publishedAtMs || 0 })),
            ].sort((a, b) => b.ts - a.ts);
            return { title: ch.title, events };
          }
          if (widget === 'chatbox') {
            await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveBroadcasts.list', isBackground: true });
            const active = await ytApi.listActiveBroadcasts(accessToken).catch(() => []);
            let messages: Array<{ name: string; text: string; ts: number }> = [];
            if (active[0]?.liveChatId) {
              await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveChatMessages.list', isBackground: true });
              const chat = await ytApi.listLiveChatMessages(accessToken, active[0].liveChatId).catch(() => ({ items: [] }));
              messages = chat.items.slice(-20).map((m) => ({ name: m.authorName, text: m.text, ts: m.publishedAtMs }));
            }
            return { title: ch.title, isLive: Boolean(active[0]), messages };
          }
          await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'liveBroadcasts.list', isBackground: true });
          const active = await ytApi.listActiveBroadcasts(accessToken).catch(() => []);
          let viewers = 0;
          let streamTitle = '';
          if (active[0]?.broadcastId) {
            streamTitle = active[0].title;
            await consumeQuotaOrThrow({ store, channelId: ch.id, endpoint: 'videos.list', isBackground: true });
            const [d] = await ytApi.getVideoDetails(accessToken, [active[0].broadcastId]).catch(() => []);
            viewers = d?.concurrentViewers ?? 0;
          }
          return { title: ch.title, isLive: Boolean(active[0]), streamTitle, concurrentViewers: viewers };
        },
      });
      res.setHeader('Cache-Control', widget === 'subgoal' || widget === 'viewers' ? 'public, max-age=20' : 'no-store');
      const resolvedGoal = req.query.goal !== undefined && !wRow ? goal : Number(widgetConfig.target ?? goal);
      res.json({ widget, goal: resolvedGoal, config: widgetConfig, ...data.data });
    } catch {
      res.status(503).json({ error: 'Overlay temporarily unavailable.' });
    }
  });

  app.use('/api/youtube', createYouTubeApiRouter({ config, store, ytApi, encryptionKey, imageProvider }));
  app.use('/api', createApiRouter({ config, store, igApi, encryptionKey }));

  const publicDir = path.resolve(__dirname, '..', 'public');
  app.get('/dashboard', (_req: Request, res: Response) => {
    res.sendFile(path.join(publicDir, 'dashboard.html'));
  });
  app.get('/connect', (_req: Request, res: Response) => {
    res.sendFile(path.join(publicDir, 'connect.html'));
  });
  app.get('/connect-youtube', (_req: Request, res: Response) => {
    res.sendFile(path.join(publicDir, 'connect-youtube.html'));
  });
  app.use(express.static(publicDir));

  app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    console.error('[server] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return { app, config, store, igApi, ytApi, encryptionKey };
}
