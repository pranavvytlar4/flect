import express, { type Express, type Request, type Response } from 'express';
import path from 'node:path';
import type { AppConfig } from './config';
import { parseEncryptionKey } from './crypto';
import { AutomationStore } from './db';
import { createApiRouter } from './routes/api';
import { createAuthRouter } from './routes/auth';
import { createLegalRouter } from './routes/legal';
import { createWebhookRouter, type RawBodyRequest } from './routes/webhook';
import { InstagramApiClient } from './services/instagramApi';

export interface AppContext {
  app: Express;
  config: AppConfig;
  store: AutomationStore;
  igApi: InstagramApiClient;
  encryptionKey: Buffer | null;
}

export function createApp(options: {
  config: AppConfig;
  store?: AutomationStore;
  igApi?: InstagramApiClient;
  fetchImpl?: typeof fetch;
}): AppContext {
  const { config } = options;
  const encryptionKey = parseEncryptionKey(config.tokenEncryptionKey);
  const store = options.store ?? new AutomationStore(config.databasePath);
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
  app.use('/webhook', createWebhookRouter({ config, store, igApi, encryptionKey }));
  app.use('/api', createApiRouter({ config, store, igApi, encryptionKey }));

  const publicDir = path.resolve(__dirname, '..', 'public');
  app.get('/dashboard', (_req: Request, res: Response) => {
    res.sendFile(path.join(publicDir, 'dashboard.html'));
  });
  app.use(express.static(publicDir));

  app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    console.error('[server] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return { app, config, store, igApi, encryptionKey };
}
