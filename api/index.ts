import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';

const config = loadConfig();
const context = createApp({ config });

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    await context.store.init();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Database initialization failed.';
    console.error('[vercel] Store init failed:', msg);
    const accept = String(req.headers.accept || '');
    res.statusCode = 503;
    if (accept.includes('text/html')) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Database Not Connected — FLECT</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#fff;font-family:system-ui,sans-serif;padding:24px}.card{max-width:520px;border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:28px;background:#0c0c0c}h1{margin:0 0 10px;font-size:1.25rem;color:#d4ff33}p{color:#cfcfcf;line-height:1.55}code{background:#1a1a1a;padding:2px 6px;border-radius:6px;color:#d4ff33}a{display:inline-block;margin-top:12px;color:#000;background:#d4ff33;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:600}</style></head><body><div class="card"><h1>Database Not Connected</h1><p>${msg.replace(/</g, '&lt;')}</p><a href="/">Back to Home</a></div></body></html>`);
    } else {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: msg }));
    }
    return;
  }
  context.app(req as unknown as Parameters<typeof context.app>[0], res as unknown as Parameters<typeof context.app>[1]);
}
