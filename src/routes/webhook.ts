import { Router, type Request, type Response } from 'express';
import type { AppConfig } from '../config';
import { timingSafeStringEqual, verifyMetaSignature } from '../crypto';
import type { AutomationStore } from '../db';
import type { InstagramApiClient } from '../services/instagramApi';
import { processInstagramWebhook } from '../services/webhookProcessor';
import type { InstagramWebhookPayload } from '../types';

export interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

export function createWebhookRouter(deps: {
  config: AppConfig;
  store: AutomationStore;
  igApi: InstagramApiClient;
  encryptionKey: Buffer | null;
}): Router {
  const router = Router();
  const { config, store, igApi, encryptionKey } = deps;

  router.get('/instagram', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (
      mode === 'subscribe' &&
      typeof token === 'string' &&
      typeof challenge === 'string' &&
      config.webhookVerifyToken.length > 0 &&
      timingSafeStringEqual(token, config.webhookVerifyToken)
    ) {
      res.status(200).type('text/plain').send(challenge);
      return;
    }

    res.status(403).send('Forbidden');
  });

  router.post('/instagram', async (req: RawBodyRequest, res: Response) => {
    if (!config.instagramAppSecret) {
      res.status(503).json({
        error: 'INSTAGRAM_APP_SECRET is required to verify webhook signatures.',
      });
      return;
    }

    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
    const signatureHeader = req.header('x-hub-signature-256');
    if (!verifyMetaSignature(rawBody, signatureHeader, config.instagramAppSecret)) {
      res.status(401).json({ error: 'Invalid X-Hub-Signature-256.' });
      return;
    }

    try {
      const payload = (req.body ?? {}) as InstagramWebhookPayload;
      await processInstagramWebhook({
        payload,
        store,
        igApi,
        encryptionKey,
      });
    } catch (err) {
      console.error('[webhook] Error processing Instagram webhook:', err);
    }

    // Meta expects HTTP 200 to prevent unnecessary retries on downstream send failures.
    res.status(200).send('EVENT_RECEIVED');
  });

  return router;
}
