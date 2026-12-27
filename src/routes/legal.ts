import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { AppConfig } from '../config';
import { verifyMetaSignedRequest } from '../crypto';
import type { AutomationStore } from '../db';

function renderLegalPage(title: string, badge: string, contentHtml: string): string {
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} — FLECT</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23000'/%3E%3Cpath d='M7 6.5H25.5L22.2 12.2H7V6.5Z' fill='%23d4ff33'/%3E%3Cpath d='M7 14.8H19.6L16.8 19.8H7V14.8Z' fill='%23ffffff'/%3E%3Cpath d='M7 22.4H13.4L11.6 25.5H7V22.4Z' fill='%23d4ff33' fill-opacity='0.5'/%3E%3C/svg%3E" />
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
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <div class="bg-canvas" aria-hidden="true">
    <div class="aurora-blob aurora-1"></div>
    <div class="aurora-blob aurora-2"></div>
    <div class="bg-grid"></div>
  </div>
  <div class="landing-shell">
    <header class="landing-nav">
      <div class="landing-nav-inner">
        <a href="/" class="brand" style="text-decoration:none;color:inherit;padding:0;">
          <div class="brand-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M4 3.5H20L17.2 8.8H4V3.5Z" fill="#D4FF33" />
              <path d="M4 11.2H15L12.6 15.8H4V11.2Z" fill="#FFFFFF" />
              <path d="M4 18.2H9.2L7.6 21H4V18.2Z" fill="#D4FF33" fill-opacity="0.5" />
            </svg>
          </div>
          <span class="brand-name" style="letter-spacing:0.12em;">FLECT</span>
        </a>
        <div class="row">
          <a href="/" class="btn btn-sm">Home</a>
          <a href="/dashboard" class="btn btn-primary btn-sm">Open Dashboard</a>
        </div>
      </div>
    </header>
    <main class="landing-main" style="max-width:820px;padding-top:36px;">
      <article class="bento-card stack" style="padding:28px 30px;gap:14px;">
        <div><span class="badge accent">${badge}</span></div>
        <h1 style="margin:0;font-size:1.7rem;letter-spacing:-0.02em;">${title}</h1>
        ${contentHtml}
      </article>
    </main>
  </div>
</body>
</html>`;
}

export function createLegalRouter(deps: {
  config: AppConfig;
  store: AutomationStore;
}): Router {
  const router = Router();
  const { config, store } = deps;

  router.get('/privacy', (_req: Request, res: Response) => {
    res.type('html').send(
      renderLegalPage(
        'Privacy Policy',
        'Legal & Meta Compliance',
        `
        <p class="muted">Last updated: ${new Date().toISOString().slice(0, 10)}</p>
        <h3>1. Information We Collect</h3>
        <p>When you connect an Instagram Business or Creator account to FLECT via official Meta OAuth, we store your Instagram account ID, username, account type, and encrypted access token. When users message your connected account, we process the incoming message text, sender Instagram-scoped ID (IGSID), and timestamp strictly to match your configured auto-reply rules and record delivery logs.</p>
        <h3>2. How We Use Data</h3>
        <p>Data is used solely to deliver automated Instagram DM replies requested by the connected account owner, enforce Meta's 24-hour messaging window and anti-spam cooldowns, and display activity logs inside your dashboard. We do not sell, rent, or share Instagram data with third-party data brokers.</p>
        <h3>3. Security &amp; Retention</h3>
        <p>Access tokens are encrypted at rest using AES-256-GCM when configured. Webhook payloads are verified using Meta's HMAC-SHA256 signature (<code>X-Hub-Signature-256</code>). Data is retained only while your Instagram account remains connected.</p>
        <h3>4. Your Rights &amp; Data Deletion</h3>
        <p>You can disconnect your Instagram account at any time from the <a href="/dashboard" style="color:var(--accent);">Dashboard</a>, which immediately deletes your stored tokens, rules, cooldowns, and message logs. See our <a href="/data-deletion" style="color:var(--accent);">Data Deletion Instructions</a> for details.</p>
      `
      )
    );
  });

  router.get('/terms', (_req: Request, res: Response) => {
    res.type('html').send(
      renderLegalPage(
        'Terms of Service',
        'Terms',
        `
        <p class="muted">Last updated: ${new Date().toISOString().slice(0, 10)}</p>
        <h3>1. Acceptable Use &amp; Meta Compliance</h3>
        <p>FLECT uses Meta's official Instagram Messaging API. By connecting an Instagram Professional (Business or Creator) account, you agree to comply with Meta Platform Terms, Developer Policies, and Instagram Community Guidelines.</p>
        <h3>2. Messaging Restrictions</h3>
        <p>Automated replies are permitted only in response to user-initiated interactions within Meta's 24-hour standard messaging window. Cold bulk messaging or unsolicited spam is strictly prohibited.</p>
        <h3>3. Availability &amp; Liability</h3>
        <p>The service is provided as-is without warranties of uninterrupted uptime. You are responsible for the auto-reply content configured on your connected accounts.</p>
      `
      )
    );
  });

  router.get('/data-deletion', (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const codeNote = code
      ? `<div class="log-card" style="border-color:var(--good);"><strong>Deletion Request Received</strong><div class="muted">Confirmation code: <code>${code.replace(/[^a-zA-Z0-9_-]/g, '')}</code></div></div>`
      : '';
    res.type('html').send(
      renderLegalPage(
        'User Data Deletion Instructions',
        'Data Deletion',
        `
        ${codeNote}
        <p>You can permanently delete all data associated with your Instagram account at any time using either method below:</p>
        <h3>Option 1: Disconnect Inside FLECT</h3>
        <p>Open the <a href="/dashboard" style="color:var(--accent);">Dashboard</a>, go to <strong>Settings</strong>, and click <strong>Disconnect Account</strong>. This immediately deletes your Instagram account record, encrypted access token, auto-reply rules, and activity logs from our database.</p>
        <h3>Option 2: Remove App Access from Instagram / Facebook</h3>
        <p>In Instagram (<em>Settings → Website permissions → Apps and websites</em>) or Facebook (<em>Settings → Business Integrations</em>), remove this app. Meta notifies our <code>/data-deletion/callback</code> endpoint and any matching account data is deleted automatically.</p>
      `
      )
    );
  });

  router.post('/data-deletion/callback', (req: Request, res: Response, next) => {
    void (async () => {
      const signedRequest =
        typeof req.body?.signed_request === 'string' ? req.body.signed_request : '';
      if (!config.instagramAppSecret) {
        res.status(503).json({ error: 'INSTAGRAM_APP_SECRET is not configured.' });
        return;
      }

      const payload = verifyMetaSignedRequest(signedRequest, config.instagramAppSecret);
      if (!payload) {
        res.status(400).json({ error: 'Invalid signed_request.' });
        return;
      }

      const userId = payload.user_id !== undefined ? String(payload.user_id) : '';
      if (userId) {
        const account = await store.getAccountByIgId(userId);
        if (account) {
          await store.deleteAccount(account.id);
        }
      }

      const confirmationCode = `del_${crypto.randomBytes(8).toString('hex')}`;
      res.json({
        url: `${config.publicBaseUrl}/data-deletion?code=${confirmationCode}`,
        confirmation_code: confirmationCode,
      });
    })().catch(next);
  });

  return router;
}
