import { Router, type Request, type Response } from 'express';
import { assertInstagramOAuthConfigured, type AppConfig } from '../config';
import {
  createSessionToken,
  createSignedState,
  encryptToken,
  parseCookies,
  verifySessionToken,
  verifySignedState,
} from '../crypto';
import type { AutomationStore } from '../db';
import type { InstagramApiClient } from '../services/instagramApi';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderHtmlPage(title: string, heading: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #e2e8f0; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 24px; }
    .card { max-width: 520px; width: 100%; background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 28px; box-shadow: 0 20px 45px rgba(0,0,0,.35); }
    h1 { margin: 0 0 12px; font-size: 1.35rem; }
    p { line-height: 1.55; color: #cbd5e1; }
    code { background: #0f172a; padding: 2px 6px; border-radius: 6px; color: #38bdf8; }
    a.btn { display: inline-block; margin-top: 16px; background: #38bdf8; color: #0f172a; font-weight: 600; padding: 10px 16px; border-radius: 8px; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(heading)}</h1>
    ${bodyHtml}
    <a class="btn" href="/dashboard">Back to Dashboard</a>
  </div>
</body>
</html>`;
}

export function createAuthRouter(deps: {
  config: AppConfig;
  store: AutomationStore;
  igApi: InstagramApiClient;
  encryptionKey: Buffer | null;
}): Router {
  const router = Router();
  const { config, store, igApi, encryptionKey } = deps;

  router.get('/instagram/connect', (req: Request, res: Response) => {
    try {
      assertInstagramOAuthConfigured(config);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Instagram OAuth is not configured.';
      if (req.query.format === 'json') {
        res.status(503).json({ error: msg });
        return;
      }
      res
        .status(503)
        .type('html')
        .send(
          renderHtmlPage(
            'Configuration Required',
            'Instagram OAuth Not Configured',
            `<p>${escapeHtml(msg)}</p><p>Set these variables in your <code>.env</code> file and restart the server.</p>`
          )
        );
      return;
    }

    const state = createSignedState(config.oauthStateSecret);
    const authorizeUrl = igApi.buildAuthorizationUrl(state);

    if (req.query.format === 'json') {
      res.json({ url: authorizeUrl });
      return;
    }

    res.redirect(authorizeUrl);
  });

  router.get('/instagram/callback', async (req: Request, res: Response) => {
    const wantsJson = req.query.format === 'json';

    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const oauthErrorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    if (oauthError) {
      if (wantsJson) {
        res.status(400).json({ error: oauthError, description: oauthErrorDesc });
        return;
      }
      res
        .status(400)
        .type('html')
        .send(
          renderHtmlPage(
            'Instagram Connection Cancelled',
            'Authorization Cancelled',
            `<p>${escapeHtml(oauthErrorDesc || oauthError)}</p>`
          )
        );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code || !state) {
      res.status(400).json({ error: 'Missing required code or state query parameter.' });
      return;
    }

    const verifiedState = verifySignedState(state, config.oauthStateSecret);
    if (!verifiedState) {
      if (wantsJson) {
        res.status(400).json({ error: 'Invalid or expired OAuth state token.' });
        return;
      }
      res
        .status(400)
        .type('html')
        .send(
          renderHtmlPage(
            'Invalid OAuth State',
            'Invalid or Expired Login Session',
            '<p>Please start the Instagram connection flow again from the dashboard.</p>'
          )
        );
      return;
    }

    try {
      assertInstagramOAuthConfigured(config);

      const tokenResult = await igApi.exchangeCodeForToken(code);
      const profiles = await igApi.getConnectedProfiles(tokenResult.accessToken);

      const accessTokenEnc = encryptToken(tokenResult.accessToken, encryptionKey);
      const tokenExpiresAt =
        tokenResult.expiresInSeconds === null
          ? 0
          : Date.now() + tokenResult.expiresInSeconds * 1000;

      const connectedResults: Array<{
        account: {
          id: string;
          igUserId: string;
          username: string;
          accountType: string | null;
          authMode: string;
          tokenExpiresAt: number;
        };
        isNew: boolean;
        webhookSubscribed: boolean;
      }> = [];

      for (const profile of profiles) {
        const { account, isNew } = await store.upsertAccount({
          igUserId: profile.igUserId,
          appScopedId: profile.appScopedId,
          username: profile.username,
          accountType: profile.accountType,
          authMode: config.authMode,
          accessTokenEnc,
          tokenExpiresAt,
        });

        if (isNew) {
          await store.seedDefaultRulesIfEmpty(account.id);
        }

        let webhookSubscribed = false;
        try {
          webhookSubscribed = await igApi.subscribeAppToWebhooks(
            profile.igUserId,
            tokenResult.accessToken,
            config.authMode
          );
        } catch (subErr) {
          console.warn(
            `[oauth] Non-fatal webhook subscription warning for @${profile.username}:`,
            subErr instanceof Error ? subErr.message : subErr
          );
        }

        connectedResults.push({
          account: {
            id: account.id,
            igUserId: account.igUserId,
            username: account.username,
            accountType: account.accountType,
            authMode: account.authMode,
            tokenExpiresAt: account.tokenExpiresAt,
          },
          isNew,
          webhookSubscribed,
        });
      }

      const primary = connectedResults[0];

      if (wantsJson) {
        res.json({
          connected: true,
          isNew: primary.isNew,
          webhookSubscribed: primary.webhookSubscribed,
          account: primary.account,
          accounts: connectedResults.map((r) => r.account),
        });
        return;
      }

      const handles = connectedResults
        .map((r) => `<code>@${escapeHtml(r.account.username)}</code>`)
        .join(', ');
      const subNote = primary.webhookSubscribed
        ? 'Webhook subscription is active for incoming DMs.'
        : 'Account saved. Confirm webhook field <code>messages</code> is subscribed in your Meta App Dashboard.';

      const cookies = parseCookies(req.headers.cookie);
      const existingSession = verifySessionToken(cookies.ig_session ?? '', config.oauthStateSecret);
      const mergedAccountIds = [
        ...(existingSession?.accountIds ?? []),
        ...connectedResults.map((r) => r.account.id),
      ];
      const sessionToken = createSessionToken(config.oauthStateSecret, mergedAccountIds);
      const isHttps = config.publicBaseUrl.startsWith('https://') || req.secure;
      res.setHeader(
        'Set-Cookie',
        `ig_session=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${isHttps ? '; Secure' : ''}`
      );

      res
        .status(200)
        .type('html')
        .send(
          renderHtmlPage(
            'Instagram Connected',
            `Connected ${connectedResults.map((r) => '@' + r.account.username).join(', ')}`,
            `<p>Instagram account(s) ${handles} linked successfully.</p><p>${subNote}</p>`
          )
        );
    } catch (err) {
      console.error('[oauth] Callback error:', err);
      const msg = err instanceof Error ? err.message : 'Failed to complete Instagram OAuth.';
      if (wantsJson) {
        res.status(400).json({ error: msg });
        return;
      }
      res
        .status(400)
        .type('html')
        .send(
          renderHtmlPage(
            'Connection Failed',
            'Could Not Connect Instagram Account',
            `<p>${escapeHtml(msg)}</p>`
          )
        );
    }
  });

  return router;
}
