import express, { type Express, type Request, type Response } from 'express';
import path from 'node:path';
import type { AppConfig } from './config';
import { parseCookies, parseEncryptionKey, verifySessionToken } from './crypto';
import { getValidAccountToken } from './services/tokenRefresher';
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
    } catch {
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

  app.use('/api/youtube', createYouTubeApiRouter({ config, store, ytApi, encryptionKey }));
  app.use('/api', createApiRouter({ config, store, igApi, encryptionKey }));

  const publicDir = path.resolve(__dirname, '..', 'public');
  app.get('/dashboard', (_req: Request, res: Response) => {
    res.sendFile(path.join(publicDir, 'dashboard.html'));
  });
  app.get('/connect', (_req: Request, res: Response) => {
    res.sendFile(path.join(publicDir, 'connect.html'));
  });
  app.use(express.static(publicDir));

  app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    console.error('[server] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return { app, config, store, igApi, ytApi, encryptionKey };
}
