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

export function renderHtmlPage(
  title: string,
  heading: string,
  bodyHtml: string,
  variant: 'success' | 'error' = 'error',
  dashboardHref = '/dashboard'
): string {
  const badgeText = variant === 'success' ? 'CONNECTED' : 'CONNECTION ERROR';
  const badgeColor = variant === 'success' ? '#7c97ff' : '#ef4444';
  const badgeBg =
    variant === 'success' ? 'rgba(124, 151, 255, 0.12)' : 'rgba(239, 68, 68, 0.12)';
  const badgeBorder =
    variant === 'success' ? 'rgba(124, 151, 255, 0.32)' : 'rgba(239, 68, 68, 0.32)';
  const iconSvg =
    variant === 'success'
      ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';

  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — FLECT</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23000'/%3E%3Cpath d='M7 6.5H25.5L22.2 12.2H7V6.5Z' fill='%235b7cff'/%3E%3Cpath d='M7 14.8H19.6L16.8 19.8H7V14.8Z' fill='%23ffffff'/%3E%3Cpath d='M7 22.4H13.4L11.6 25.5H7V22.4Z' fill='%235b7cff' fill-opacity='0.5'/%3E%3C/svg%3E" />
  <script>
    (function () {
      try {
        var saved = localStorage.getItem('ig_theme');
        var theme = (saved === 'light' || saved === 'dark')
          ? saved
          : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
        document.documentElement.setAttribute('data-theme', theme);
      } catch (e) {}
    })();
  </script>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@500&family=Instrument+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    :root, [data-theme="dark"] {
      --bg: #000000;
      --surface: rgba(14, 14, 14, 0.8);
      --border: rgba(255, 255, 255, 0.12);
      --text: #ffffff;
      --muted: #a3a3a3;
      --code-bg: rgba(124, 151, 255, 0.1);
      --code-text: #7c97ff;
      --code-border: rgba(124, 151, 255, 0.28);
      --btn-ghost-bg: rgba(255, 255, 255, 0.06);
      --btn-ghost-border: rgba(255, 255, 255, 0.14);
      --btn-ghost-text: #e5e5e5;
      --logo-mid: #ffffff;
    }
    [data-theme="light"] {
      --bg: #ffffff;
      --surface: rgba(248, 248, 248, 0.82);
      --border: rgba(0, 0, 0, 0.1);
      --text: #000000;
      --muted: #525252;
      --code-bg: rgba(111, 138, 0, 0.1);
      --code-text: #273a9e;
      --code-border: rgba(111, 138, 0, 0.28);
      --btn-ghost-bg: rgba(0, 0, 0, 0.04);
      --btn-ghost-border: rgba(0, 0, 0, 0.14);
      --btn-ghost-text: #171717;
      --logo-mid: #000000;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; min-height: 100%; background: var(--bg); color: var(--text); font-family: 'Instrument Sans', system-ui, -apple-system, sans-serif; }
    .bg-canvas { position: fixed; inset: 0; z-index: 0; pointer-events: none; overflow: hidden; contain: strict; will-change: transform; }
    .bg-particles { position: absolute; inset: 0; width: 100%; height: 100%; }
    .wrap { position: relative; z-index: 1; min-height: 100vh; display: grid; place-items: center; padding: 24px; }
    .card {
      max-width: 480px;
      width: 100%;
      background: var(--surface);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      border: 1px solid var(--border);
      border-radius: 22px;
      padding: 32px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
    }
    .brand { display: inline-flex; align-items: center; gap: 10px; text-decoration: none; color: var(--text); font-family: 'Geist Mono', ui-monospace, monospace; font-size: 0.84rem; font-weight: 500; letter-spacing: 0.2em; margin-bottom: 24px; }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 5px 12px;
      border-radius: 999px;
      font-family: 'Geist Mono', ui-monospace, monospace;
      font-size: 0.7rem;
      letter-spacing: 0.08em;
      color: ${badgeColor};
      background: ${badgeBg};
      border: 1px solid ${badgeBorder};
      margin-bottom: 16px;
    }
    [data-theme="light"] .badge {
      color: ${variant === 'success' ? '#273a9e' : '#b91c1c'};
      background: ${variant === 'success' ? 'rgba(91, 124, 255, 0.28)' : 'rgba(220, 38, 38, 0.1)'};
      border-color: ${variant === 'success' ? 'rgba(111, 138, 0, 0.3)' : 'rgba(220, 38, 38, 0.28)'};
    }
    h1 { margin: 0 0 12px; font-size: 1.5rem; font-weight: 700; letter-spacing: -0.025em; line-height: 1.2; }
    p { margin: 0 0 10px; font-size: 0.94rem; line-height: 1.6; color: var(--muted); }
    code { font-family: 'Geist Mono', ui-monospace, monospace; font-size: 0.84em; background: var(--code-bg); color: var(--code-text); border: 1px solid var(--code-border); padding: 2px 8px; border-radius: 6px; }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 24px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 11px 22px;
      border-radius: 999px;
      font-size: 0.9rem;
      font-weight: 600;
      text-decoration: none;
      transition: transform 0.15s ease, opacity 0.15s ease;
    }
    .btn:hover { transform: translateY(-1px); opacity: 0.92; }
    .btn-primary { background: #5b7cff; color: #ffffff; border: 1px solid #5b7cff; }
    .btn-secondary { background: var(--btn-ghost-bg); color: var(--btn-ghost-text); border: 1px solid var(--btn-ghost-border); }
  </style>
</head>
<body>
  <div class="bg-canvas" aria-hidden="true"></div>
  <main class="wrap">
    <div class="card">
      <a href="/" class="brand">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 3.5H20L17.2 8.8H4V3.5Z" fill="#7c97ff" />
          <path d="M4 11.2H15L12.6 15.8H4V11.2Z" fill="var(--logo-mid)" />
          <path d="M4 18.2H9.2L7.6 21H4V18.2Z" fill="var(--logo-mid)" fill-opacity="0.48" />
        </svg>
        <span>FLECT</span>
      </a>
      <div><span class="badge">${iconSvg}<span>${badgeText}</span></span></div>
      <h1>${escapeHtml(heading)}</h1>
      ${bodyHtml}
      <div class="actions">
        <a class="btn btn-primary" href="${escapeHtml(dashboardHref)}">Back to Dashboard &rarr;</a>
        <a class="btn btn-secondary" href="/">Home</a>
      </div>
    </div>
  </main>
  <script src="/bg-canvas.js?v=11"></script>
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
            `<p>Instagram account(s) ${handles} linked successfully.</p><p>${subNote}</p>`,
            'success',
            '/dashboard?platform=instagram'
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
