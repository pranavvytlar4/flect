import express, { type Express, type Request, type Response } from 'express';
import path from 'node:path';
import type { AppConfig } from './config';
import { parseEncryptionKey } from './crypto';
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
