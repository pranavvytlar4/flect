import { Router, type NextFunction, type Request, type Response } from 'express';
import { assertYouTubeOAuthConfigured, type AppConfig } from '../config';
import {
  createSessionToken,
  createSignedState,
  encryptToken,
  parseCookies,
  timingSafeStringEqual,
  verifySessionToken,
  verifySignedState,
} from '../crypto';
import { toPublicYouTubeChannel, type AutomationStore } from '../db';
import { extractYouTubeVideoId, validateRuleInput } from '../services/ruleEngine';
import type { YouTubeApiClient } from '../services/youtubeApi';
import { getValidYouTubeToken, pollYouTubeChannel } from '../services/youtubePoller';
import type { RuleMatchType } from '../types';
import { renderHtmlPage } from './auth';

const VALID_MATCH_TYPES = new Set<RuleMatchType>(['exact', 'contains', 'starts_with', 'regex']);

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseKeywords(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  if (typeof raw === 'string') return raw.split(',').map((x) => x.trim()).filter(Boolean);
  return [];
}

interface AuthRequest extends Request {
  ytAuth?: { role: 'admin' | 'user'; allowedChannelIds: Set<string> | null };
}

export function createYouTubeAuthRouter(deps: {
  config: AppConfig;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  encryptionKey: Buffer | null;
}): Router {
  const router = Router();
  const { config, store, ytApi, encryptionKey } = deps;

  router.get('/youtube/connect', (req: Request, res: Response) => {
    try {
      assertYouTubeOAuthConfigured(config);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google/YouTube OAuth is not configured.';
      if (req.query.format === 'json') {
        res.status(503).json({ error: msg });
        return;
      }
      res.status(503).type('html').send(
        renderHtmlPage(
          'YouTube Setup Required',
          'YouTube OAuth Not Configured',
          `<p>${escapeHtml(msg)}</p><p>Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in your Vercel Environment Variables, then redeploy.</p>`,
          'error'
        )
      );
      return;
    }

    const state = createSignedState(config.oauthStateSecret);
    const url = ytApi.buildAuthorizationUrl(state);
    if (req.query.format === 'json') {
      res.json({ url });
      return;
    }
    res.redirect(url);
  });

  router.get('/youtube/callback', async (req: Request, res: Response) => {
    const wantsJson = req.query.format === 'json';
    const oauthErr = typeof req.query.error === 'string' ? req.query.error : '';
    if (oauthErr) {
      if (wantsJson) {
        res.status(400).json({ error: oauthErr });
        return;
      }
      res.status(400).type('html').send(
        renderHtmlPage('YouTube Cancelled', 'Authorization Cancelled', `<p>${escapeHtml(oauthErr)}</p>`, 'error')
      );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code || !state || !verifySignedState(state, config.oauthStateSecret)) {
      res.status(400).type('html').send(
        renderHtmlPage('Invalid State', 'Invalid or Expired Login Session', '<p>Please start the YouTube connection flow again.</p>', 'error')
      );
      return;
    }

    try {
      assertYouTubeOAuthConfigured(config);
      const tokens = await ytApi.exchangeCodeForTokens(code);
      const profile = await ytApi.getMyChannel(tokens.accessToken);
      const accessTokenEnc = encryptToken(tokens.accessToken, encryptionKey);
      const refreshTokenEnc = tokens.refreshToken ? encryptToken(tokens.refreshToken, encryptionKey) : null;
      const tokenExpiresAt = Date.now() + tokens.expiresInSeconds * 1000;

      const { channel, isNew } = await store.upsertYouTubeChannel({
        channelId: profile.channelId,
        title: profile.title,
        handle: profile.handle,
        accessTokenEnc,
        refreshTokenEnc,
        tokenExpiresAt,
      });

      if (isNew) {
        await store.seedDefaultYouTubeRulesIfEmpty(channel.id);
      }

      if (wantsJson) {
        res.json({ connected: true, isNew, channel: toPublicYouTubeChannel(channel) });
        return;
      }

      const cookies = parseCookies(req.headers.cookie);
      const existing = verifySessionToken(cookies.yt_session ?? '', config.oauthStateSecret);
      const merged = [...(existing?.accountIds ?? []), channel.id];
      const token = createSessionToken(config.oauthStateSecret, merged);
      const isHttps = config.publicBaseUrl.startsWith('https://') || req.secure;
      res.setHeader(
        'Set-Cookie',
        `yt_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${isHttps ? '; Secure' : ''}`
      );

      const handleText = channel.handle ? `<code>${escapeHtml(channel.handle)}</code>` : `<code>${escapeHtml(channel.title)}</code>`;
      res.status(200).type('html').send(
        renderHtmlPage(
          'YouTube Connected',
          `Connected ${channel.title}`,
          `<p>YouTube channel ${handleText} linked successfully.</p><p>Comments are checked automatically on schedule, or click <strong>Poll Now</strong> in your dashboard.</p>`,
          'success'
        )
      );
    } catch (err) {
      console.error('[youtube-oauth] Callback error:', err);
      const msg = err instanceof Error ? err.message : 'Failed to connect YouTube channel.';
      if (wantsJson) {
        res.status(400).json({ error: msg });
        return;
      }
      res.status(400).type('html').send(
        renderHtmlPage('YouTube Connection Failed', 'Could Not Connect YouTube Channel', `<p>${escapeHtml(msg)}</p>`, 'error')
      );
    }
  });

  return router;
}

export function createYouTubeApiRouter(deps: {
  config: AppConfig;
  store: AutomationStore;
  ytApi: YouTubeApiClient;
  encryptionKey: Buffer | null;
}): Router {
  const router = Router();
  const { config, store, ytApi, encryptionKey } = deps;

  function asyncHandler(fn: (req: AuthRequest, res: Response, next: NextFunction) => Promise<void>) {
    return (req: AuthRequest, res: Response, next: NextFunction): void => {
      void fn(req, res, next).catch(next);
    };
  }

  function requireYouTubeAuth(req: AuthRequest, res: Response, next: NextFunction): void {
    const headerKey = req.header('x-api-key');
    const authHeader = req.header('authorization');
    const bearer = authHeader && authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const provided = headerKey || bearer;
    if (provided && config.adminApiKey && timingSafeStringEqual(provided, config.adminApiKey)) {
      req.ytAuth = { role: 'admin', allowedChannelIds: null };
      next();
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const ytSession = verifySessionToken(cookies.yt_session ?? '', config.oauthStateSecret);
    if (ytSession && ytSession.accountIds.length > 0) {
      req.ytAuth = { role: 'user', allowedChannelIds: new Set(ytSession.accountIds) };
      next();
      return;
    }

    // Allow signed-in Instagram users to view YouTube tab status/empty list without 401 flash
    const igSession = verifySessionToken(cookies.ig_session ?? '', config.oauthStateSecret);
    if (igSession && igSession.accountIds.length > 0) {
      req.ytAuth = { role: 'user', allowedChannelIds: new Set() };
      next();
      return;
    }

    res.status(401).json({ error: 'Unauthorized: sign in first.' });
  }

  router.use(requireYouTubeAuth);

  router.param('id', (req: AuthRequest, res: Response, next: NextFunction, id: string) => {
    if (req.ytAuth?.role === 'user' && !req.ytAuth.allowedChannelIds?.has(id)) {
      res.status(403).json({ error: 'Forbidden: you do not have access to this YouTube channel.' });
      return;
    }
    next();
  });

  router.get('/channels', asyncHandler(async (req, res) => {
    const all = await store.listYouTubeChannels();
    const visible =
      req.ytAuth?.role === 'user'
        ? all.filter((c) => req.ytAuth?.allowedChannelIds?.has(c.id))
        : all;
    res.json({
      configured: Boolean(config.googleClientId && config.googleClientSecret),
      channels: visible.map(toPublicYouTubeChannel),
    });
  }));

  router.get('/channels/:id', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    res.json({
      channel: toPublicYouTubeChannel(ch),
      rules: await store.listYouTubeRules(ch.id),
      logs: await store.listYouTubeLogs(ch.id, 50),
    });
  }));

  router.patch('/channels/:id', asyncHandler(async (req, res) => {
    const isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;
    if (isActive === undefined) {
      res.status(400).json({ error: 'isActive boolean is required.' });
      return;
    }
    const updated = await store.updateYouTubeChannelActive(req.params.id, isActive);
    if (!updated) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    res.json({ channel: toPublicYouTubeChannel(updated) });
  }));

  router.delete('/channels/:id', asyncHandler(async (req, res) => {
    const deleted = await store.deleteYouTubeChannel(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    res.json({ deleted: true });
  }));

  router.post('/channels/:id/rules', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Untitled Rule';
    const matchType = body.matchType as RuleMatchType;
    if (!VALID_MATCH_TYPES.has(matchType)) {
      res.status(400).json({ error: 'Invalid matchType.' });
      return;
    }
    const keywords = parseKeywords(body.keywords);
    const replyText = typeof body.replyText === 'string' ? body.replyText : '';
    const err = validateRuleInput({ matchType, keywords, replyText });
    if (err) {
      res.status(400).json({ error: err });
      return;
    }
    const rawTarget = typeof body.targetVideoId === 'string' ? body.targetVideoId.trim() : '';
    const targetVideoId = rawTarget ? extractYouTubeVideoId(rawTarget) : null;
    if (rawTarget && !targetVideoId) {
      res.status(400).json({
        error: 'Could not extract a YouTube Short/video ID. Paste a link like https://www.youtube.com/shorts/VIDEO_ID or leave blank for all Shorts/videos.',
      });
      return;
    }

    const rule = await store.createYouTubeRule({
      channelId: ch.id,
      name,
      matchType,
      keywords,
      replyText,
      targetVideoId,
      priority: Number.isFinite(Number(body.priority)) ? Math.floor(Number(body.priority)) : 100,
      caseSensitive: body.caseSensitive === true,
      isActive: body.isActive !== false,
    });
    res.status(201).json({ rule });
  }));

  router.patch('/channels/:id/rules/:ruleId', asyncHandler(async (req, res) => {
    const existing = await store.getYouTubeRuleById(req.params.ruleId, req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Rule not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const matchType = body.matchType !== undefined ? (body.matchType as RuleMatchType) : existing.matchType;
    const keywords = body.keywords !== undefined ? parseKeywords(body.keywords) : existing.keywords;
    const replyText = typeof body.replyText === 'string' ? body.replyText : existing.replyText;
    const err = validateRuleInput({ matchType, keywords, replyText });
    if (err) {
      res.status(400).json({ error: err });
      return;
    }
    let nextTargetVideoId: string | null | undefined = undefined;
    if (body.targetVideoId !== undefined) {
      const rawTarget = typeof body.targetVideoId === 'string' ? body.targetVideoId.trim() : '';
      if (!rawTarget) {
        nextTargetVideoId = null;
      } else {
        const extracted = extractYouTubeVideoId(rawTarget);
        if (!extracted) {
          res.status(400).json({ error: 'Invalid YouTube Short/video URL or ID.' });
          return;
        }
        nextTargetVideoId = extracted;
      }
    }

    const updated = await store.updateYouTubeRule(req.params.ruleId, req.params.id, {
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined,
      matchType,
      keywords,
      replyText,
      targetVideoId: nextTargetVideoId,
      priority: Number.isFinite(Number(body.priority)) ? Math.floor(Number(body.priority)) : undefined,
      caseSensitive: typeof body.caseSensitive === 'boolean' ? body.caseSensitive : undefined,
      isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
    });
    res.json({ rule: updated });
  }));

  router.delete('/channels/:id/rules/:ruleId', asyncHandler(async (req, res) => {
    const deleted = await store.deleteYouTubeRule(req.params.ruleId, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Rule not found.' });
      return;
    }
    res.json({ deleted: true });
  }));

  router.get('/channels/:id/videos', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    try {
      const accessToken = await getValidYouTubeToken({
        channel: ch,
        store,
        ytApi,
        encryptionKey,
        now: Date.now(),
      });
      const grouped = await ytApi.listCategorizedVideos(accessToken, ch.channelId, 24);
      const flat = [...grouped.videos, ...grouped.shorts, ...grouped.lives];
      res.json({ videos: flat, grouped });
    } catch (err) {
      res.json({
        videos: [],
        grouped: { videos: [], shorts: [], lives: [] },
        warning: err instanceof Error ? err.message : 'Could not load YouTube Shorts/videos.',
      });
    }
  }));

  router.post('/channels/:id/poll', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const result = await pollYouTubeChannel({ channel: ch, store, ytApi, encryptionKey });
    res.json({
      result,
      channel: toPublicYouTubeChannel((await store.getYouTubeChannelById(ch.id))!),
      logs: await store.listYouTubeLogs(ch.id, 50),
    });
  }));

  router.delete('/channels/:id/logs/:logId', asyncHandler(async (req, res) => {
    const deleted = await store.deleteYouTubeLog(req.params.logId, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'YouTube log entry not found.' });
      return;
    }
    res.json({ deleted: true });
  }));

  router.delete('/channels/:id/logs', asyncHandler(async (req, res) => {
    const ch = await store.getYouTubeChannelById(req.params.id);
    if (!ch) {
      res.status(404).json({ error: 'YouTube channel not found.' });
      return;
    }
    const deletedCount = await store.clearYouTubeLogs(ch.id);
    res.json({ deleted: true, deletedCount });
  }));

  return router;
}
