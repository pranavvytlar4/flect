# Instagram DM Automation (Multi-Tenant Node.js + TypeScript)

Multi-tenant Instagram Direct Message auto-reply service built with **Express**, **TypeScript**, **SQLite (`node:sqlite`)**, and Meta's official **Instagram API with Instagram Login**.

## Features

- **Multi-tenant OAuth (`Instagram API with Instagram Login`):** Clients connect their Instagram Business/Creator accounts at `/auth/instagram/connect`, exchanging short-lived tokens for 60-day long-lived tokens and refreshing them proactively.
- **Encrypted Token Storage:** Access tokens are encrypted at rest with AES-256-GCM when `TOKEN_ENCRYPTION_KEY` is configured.
- **Secure Webhook Processing:** Verifies `GET /webhook/instagram` challenges and `POST /webhook/instagram` HMAC-SHA256 signatures (`X-Hub-Signature-256`) using the raw request buffer.
- **Keyword & FAQ Rule Engine:** Supports `exact`, `contains`, `starts_with`, `regex`, priority ordering, `{{username}}`/`{{keyword}}` template variables, optional quick-reply buttons, and a configurable fallback reply.
- **Built-in Safeguards:** Ignores echo messages (preventing infinite loops), deduplicates retried webhook `mid`s, enforces Meta's 24-hour messaging window, and applies a per-sender cooldown.
- **Admin Dashboard & REST API:** Lightweight dashboard at `/` and protected REST endpoints under `/api/*`.

---

## 1. Local Setup

1. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Generate strong secrets for `ADMIN_API_KEY`, `WEBHOOK_VERIFY_TOKEN`, and `TOKEN_ENCRYPTION_KEY`:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Install dependencies and start in development mode:
   ```powershell
   npm.cmd install
   npm.cmd run dev
   ```
4. Open http://localhost:3000 in your browser and enter your `ADMIN_API_KEY`.

To build and run the test suite:
```powershell
npm.cmd run build
npm.cmd test
```

---

## 2. Meta Developer App Setup (Required for Live Instagram DMs)

1. Go to https://developers.facebook.com/ and create an App (use case: **Manage messaging & content on Instagram** / **Instagram**).
2. Under **Instagram -> API setup with Instagram login**:
   - Copy the **Instagram App ID** -> `INSTAGRAM_APP_ID`
   - Copy the **Instagram App Secret** -> `INSTAGRAM_APP_SECRET`
   - Add your OAuth Redirect URI (must be HTTPS for live Meta callbacks):
     `https://your-domain.example/auth/instagram/callback`
3. Under **Webhooks** (for `Instagram`):
   - Callback URL: `https://your-domain.example/webhook/instagram`
   - Verify Token: match `WEBHOOK_VERIFY_TOKEN` in `.env`
   - Subscribe to the **`messages`** field.
4. **Local testing with HTTPS:** Expose port `3000` with `ngrok` or Cloudflare Tunnel (`ngrok http 3000`), then set `PUBLIC_BASE_URL` and `INSTAGRAM_REDIRECT_URI` in `.env` to your HTTPS tunnel URL.
5. **Account requirements & App Review:**
   - Every connected Instagram account must be a **Business** or **Creator** account (with Connected Tools / Message Access enabled in Instagram Settings).
   - While in development (**Standard Access**), only Instagram accounts added as **Instagram Testers** in your Meta App Dashboard can connect and trigger replies.
   - To serve external users/clients in production (**Advanced Access**), submit `instagram_basic` and `instagram_manage_messages` (or `instagram_business_basic` and `instagram_business_manage_messages` for standalone Instagram Login) for **Meta App Review** and complete **Business Verification**.

---

## 3. Going Public (24/7 Hosting + Meta Live Mode)

1. **Deploy with Docker / Render / Railway:**
   - This repo includes [Dockerfile](Dockerfile) and [render.yaml](render.yaml) configured for persistent SQLite storage at `/app/data/ig-automation.db` (`Node >= 22.13.0`).
   - Set `PUBLIC_BASE_URL=https://your-public-domain.com` and `INSTAGRAM_REDIRECT_URI=https://your-public-domain.com/auth/instagram/callback`, plus a 64-hex `TOKEN_ENCRYPTION_KEY`.
2. **Fill Required Legal & Deletion URLs in Meta App → App Settings → Basic:**
   - **Privacy Policy URL:** `https://your-public-domain.com/privacy`
   - **Terms of Service URL:** `https://your-public-domain.com/terms`
   - **User Data Deletion URL:** `https://your-public-domain.com/data-deletion`
   - **Data Deletion Callback URL (optional):** `https://your-public-domain.com/data-deletion/callback`
3. **Public Self-Serve Access:**
   - Anyone visiting `/` can click **Connect Instagram** via Meta OAuth and automatically receive a signed `HttpOnly` `ig_session` cookie scoped strictly to their own connected Instagram account(s)—no `ADMIN_API_KEY` required.
   - Site owners can still use `ADMIN_API_KEY` to inspect or manage all accounts.
4. **Publish Meta App:**
   - Complete **Business Verification** in Meta Business Suite, pass **App Review** for messaging permissions, and switch your Meta App from **Unpublished** to **Live**.
