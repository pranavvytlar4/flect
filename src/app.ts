import express, { type Express, type Request, type Response } from 'express';
import path from 'node:path';
import type { AppConfig } from './config';
import { parseCookies, parseEncryptionKey, verifySessionToken } from './crypto';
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
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf;
      },
    })
  );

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

  // Lightweight status check so the UI knows if CUSTOM_IMAGE_API_URL is connected (no secrets exposed)
  app.get('/api/thumbnails/status', (_req: Request, res: Response) => {
    res.json({
      configured: Boolean(config.customImageApiUrl),
    });
  });

  // Custom self-hosted Thumbnail AI API bridge (forwards securely with server-side Bearer key)
  app.post('/api/thumbnails/generate', async (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const igSess = verifySessionToken(cookies.ig_session ?? '', config.oauthStateSecret);
    const ytSess = verifySessionToken(cookies.yt_session ?? '', config.oauthStateSecret);
    const adminHdr = req.header('x-api-key') || '';
    const hasAdmin = Boolean(config.adminApiKey && adminHdr && adminHdr === config.adminApiKey);
    const hasUser = Boolean((igSess && igSess.accountIds.length > 0) || (ytSess && ytSess.accountIds.length > 0));
    if (!hasAdmin && !hasUser) {
      res.status(401).json({ error: 'Unauthorized: sign in to generate AI thumbnails.' });
      return;
    }

    if (!config.customImageApiUrl) {
      res.status(503).json({
        error:
          'Your custom Thumbnail AI API is not connected yet. Deploy thumbnail-api/ and set CUSTOM_IMAGE_API_URL (and CUSTOM_IMAGE_API_KEY) in Vercel.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 600) : '';
    if (!prompt || prompt.length < 2) {
      res.status(400).json({ error: 'Enter a thumbnail prompt first.' });
      return;
    }
    const format = body.format === '9:16' ? '9:16' : '16:9';
    const style = typeof body.style === 'string' ? body.style : 'bold-fire';
    const width = format === '9:16' ? 576 : 1024;
    const height = format === '9:16' ? 1024 : 576;

    try {
      const fetchFn = options.fetchImpl ?? fetch;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (config.customImageApiKey) {
        headers.Authorization = `Bearer ${config.customImageApiKey}`;
      }
      const upstream = await fetchFn(`${config.customImageApiUrl}/generate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ prompt, style, width, height }),
      });
      const data = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
      if (!upstream.ok) {
        res.status(upstream.status).json({
          error:
            typeof data.detail === 'string'
              ? data.detail
              : typeof data.error === 'string'
                ? data.error
                : `Thumbnail AI API returned HTTP ${upstream.status}.`,
        });
        return;
      }
      const b64 = typeof data.imageBase64 === 'string' ? data.imageBase64 : '';
      const mime = typeof data.mimeType === 'string' && data.mimeType.startsWith('image/')
        ? data.mimeType
        : 'image/png';
      if (!b64) {
        res.status(502).json({ error: 'Your Thumbnail AI API did not return imageBase64.' });
        return;
      }
      res.json({
        imageDataUrl: `data:${mime};base64,${b64}`,
        promptUsed: typeof data.promptUsed === 'string' ? data.promptUsed : prompt,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? `Could not reach your Thumbnail AI API: ${err.message}` : 'Could not reach your Thumbnail AI API.',
      });
    }
  });

  app.use('/api/youtube', createYouTubeApiRouter({ config, store, ytApi, encryptionKey }));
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
