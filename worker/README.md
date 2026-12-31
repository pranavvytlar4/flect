# FLECT YouTube Live Chat Bot Worker

Vercel Functions cannot stay open for a multi-hour live stream, so live chat polling runs in this lightweight standalone worker (`worker/liveChatWorker.ts`).

## Free & Low-Cost Hosting Options

| Host | Free Always-On? | Approx. Cost |
| --- | --- | --- |
| Your PC while streaming (`worker/start-local.ps1`) | Yes | **$0/mo** |
| Oracle Cloud Always Free (ARM VM) | Yes (24/7) | **$0/mo** |
| Fly.io (`shared-cpu-1x`, 256 MB) | Limited allowance | **~$2.20/mo** |
| Railway (Hobby) | No (free sleeps in 5–10 min) | **$5/mo min** |
| Render (Starter worker) | No (workers paid only) | **$7/mo** |

## Required Environment Variables

Use the exact same values as your Vercel project:

- `DATABASE_URL`
- `TOKEN_ENCRYPTION_KEY`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI`

## Local Quick Start (Windows PowerShell)

```powershell
.\worker\start-local.ps1
```

Then in FLECT → **YouTube → Live Chat Bot**:
1. Configure `!discord`, `!specs`, `!ip`, `!rank` and turn the bot **ON**.
2. Go live on YouTube and click **Start Session**.
3. Click **Stop Session** when your stream ends.

The worker enforces:
- `pollingIntervalMillis` from YouTube (minimum 5 s)
- Per-user and global cooldowns
- Own-channel loop protection & deduplication (`youtube_live_bot_logs`)
- Shared daily quota buffer (stops automatically before draining your 10,000 units/day)
