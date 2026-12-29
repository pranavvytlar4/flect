import { Router, type NextFunction, type Request, type Response } from 'express';
import type { AppConfig } from '../config';
import {
  createSessionToken,
  decryptToken,
  encryptToken,
  parseCookies,
  timingSafeStringEqual,
  verifySessionToken,
} from '../crypto';
import { toPublicAccount, type AutomationStore } from '../db';
import type { InstagramApiClient } from '../services/instagramApi';
import { matchRule, validateRuleInput } from '../services/ruleEngine';
import { getValidAccountToken } from '../services/tokenRefresher';
import type { QuickReplyOption, RuleChannel, RuleMatchType } from '../types';

interface AuthContext {
  role: 'admin' | 'user';
  allowedAccountIds: Set<string> | null;
}

interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
}

const VALID_MATCH_TYPES = new Set<RuleMatchType>(['exact', 'contains', 'starts_with', 'regex']);
const VALID_RULE_CHANNELS = new Set<RuleChannel>(['dm', 'comment', 'mention']);

function parseChannels(raw: unknown): RuleChannel[] {
  if (!Array.isArray(raw)) return ['dm'];
  const valid = raw.map((c) => String(c) as RuleChannel).filter((c) => VALID_RULE_CHANNELS.has(c));
  return valid.length > 0 ? Array.from(new Set(valid)) : ['dm'];
}

function parseKeywords(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function parseQuickReplies(raw: unknown): QuickReplyOption[] {
  if (!Array.isArray(raw)) return [];
  const out: QuickReplyOption[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    const payload = typeof obj.payload === 'string' ? obj.payload.trim() : title;
    if (!title) continue;
    let validUrl: string | undefined;
    if (typeof obj.url === 'string' && obj.url.trim()) {
      const candidate = obj.url.trim();
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          validUrl = parsed.toString();
        }
      } catch {
        validUrl = undefined;
      }
    }
    const opt: QuickReplyOption = validUrl
      ? { title: title.slice(0, 20), payload: payload || title, url: validUrl }
      : { title: title.slice(0, 20), payload: payload || title };
    out.push(opt);
    if (out.length >= 13) break;
  }
  return out;
}

export function createApiRouter(deps: {
  config: AppConfig;
  store: AutomationStore;
  igApi: InstagramApiClient;
  encryptionKey: Buffer | null;
}): Router {
  const router = Router();
  const { config, store, igApi, encryptionKey } = deps;

  function asyncHandler(
    fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>
  ) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      void fn(req, res, next).catch(next);
    };
  }

  function clearSessionCookie(res: Response, platform?: 'instagram' | 'youtube'): void {
    const isHttps = config.publicBaseUrl.startsWith('https://');
    const sec = isHttps ? '; Secure' : '';
    const cookies: string[] = [];
    if (!platform || platform === 'instagram') {
      cookies.push(`ig_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`);
    }
    if (!platform || platform === 'youtube') {
      cookies.push(`yt_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`);
    }
    res.setHeader('Set-Cookie', cookies);
  }

  router.post('/auth/logout', (req: Request, res: Response) => {
    const rawPlat = typeof req.body?.platform === 'string' ? req.body.platform.trim() : '';
    const platform =
      rawPlat === 'instagram' || rawPlat === 'youtube' ? rawPlat : undefined;
    clearSessionCookie(res, platform);
    res.json({ ok: true, platform: platform ?? 'all' });
  });

  function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const headerKey = req.header('x-api-key');
    const authHeader = req.header('authorization');
    const bearerKey =
      authHeader && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';

    const providedKey = headerKey || bearerKey;
    if (providedKey) {
      if (!config.adminApiKey) {
        res.status(503).json({
          error: 'ADMIN_API_KEY is not configured. Set it in .env before using API key auth.',
        });
        return;
      }
      if (timingSafeStringEqual(providedKey, config.adminApiKey)) {
        req.auth = { role: 'admin', allowedAccountIds: null };
        next();
        return;
      }
      res.status(401).json({ error: 'Unauthorized: invalid API key.' });
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const session = verifySessionToken(cookies.ig_session ?? '', config.oauthStateSecret);
    const ytSession = verifySessionToken(cookies.yt_session ?? '', config.oauthStateSecret);
    if (session && session.accountIds.length > 0) {
      req.auth = { role: 'user', allowedAccountIds: new Set(session.accountIds) };
      next();
      return;
    }
    if (ytSession && ytSession.accountIds.length > 0) {
      req.auth = { role: 'user', allowedAccountIds: new Set() };
      next();
      return;
    }

    res.status(401).json({
      error: 'Unauthorized: connect with Instagram or provide a valid Admin API Key.',
    });
  }

  router.use(requireAuth);

  router.param('id', (req: AuthenticatedRequest, res: Response, next: NextFunction, id: string) => {
    if (req.auth?.role === 'user' && !req.auth.allowedAccountIds?.has(id)) {
      res.status(403).json({ error: 'Forbidden: you do not have access to this account.' });
      return;
    }
    next();
  });

  router.get('/auth/me', (req: AuthenticatedRequest, res: Response) => {
    res.json({
      authenticated: true,
      role: req.auth?.role ?? 'user',
      accountIds: req.auth?.allowedAccountIds ? Array.from(req.auth.allowedAccountIds) : null,
    });
  });

  router.get('/status', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const oauthConfigured =
      Boolean(config.instagramAppId && config.instagramAppSecret && config.instagramRedirectUri) &&
      (config.authMode !== 'unified' || Boolean(config.metaConfigId));
    const allAccounts = await store.listAccounts();
    const visibleAccounts =
      req.auth?.role === 'user'
        ? allAccounts.filter((acc) => req.auth?.allowedAccountIds?.has(acc.id))
        : allAccounts;

    res.json({
      role: req.auth?.role ?? 'user',
      authMode: config.authMode,
      oauthConfigured,
      youtubeConfigured: Boolean(config.googleClientId && config.googleClientSecret),
      webhookConfigured: Boolean(config.instagramAppSecret && config.webhookVerifyToken),
      encryptionEnabled: encryptionKey !== null,
      graphApiVersion: config.graphApiVersion,
      redirectUri: config.instagramRedirectUri,
      webhookUrl: `${config.publicBaseUrl}/webhook/instagram`,
      accountCount: visibleAccounts.length,
    });
  }));

  router.get('/analytics', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const daysRaw = Number.parseInt(String(req.query.days ?? '14'), 10);
    const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 1), 90) : 14;
    const platform =
      req.query.platform === 'instagram'
        ? 'instagram'
        : req.query.platform === 'youtube'
          ? 'youtube'
          : 'all';
    const cookies = parseCookies(req.headers.cookie);
    const ytSession = verifySessionToken(cookies.yt_session ?? '', config.oauthStateSecret);

    const accountIds =
      platform === 'youtube'
        ? []
        : req.auth?.role === 'admin'
          ? null
          : Array.from(req.auth?.allowedAccountIds ?? []);
    const youtubeChannelIds =
      platform === 'instagram'
        ? []
        : req.auth?.role === 'admin'
          ? null
          : ytSession?.accountIds ?? [];

    const summary = await store.getAnalytics({ accountIds, youtubeChannelIds, days });
    res.json(summary);
  }));

  router.get('/accounts', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const all = await store.listAccounts();
    const visible =
      req.auth?.role === 'user'
        ? all.filter((acc) => req.auth?.allowedAccountIds?.has(acc.id))
        : all;
    res.json({ accounts: visible.map((acc) => toPublicAccount(acc)) });
  }));

  router.get('/accounts/:id', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({
      account: toPublicAccount(account),
      rules: await store.listRules(account.id),
      logs: await store.listMessageLogs(account.id, 50),
    });
  }));

  router.patch('/accounts/:id', asyncHandler(async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    let cooldownSeconds: number | undefined;

    if (body.cooldownSeconds !== undefined) {
      const num = Number(body.cooldownSeconds);
      if (!Number.isFinite(num) || num < 0 || num > 86400) {
        res.status(400).json({ error: 'cooldownSeconds must be between 0 and 86400.' });
        return;
      }
      cooldownSeconds = Math.floor(num);
    }

    if (
      body.defaultReplyText !== undefined &&
      typeof body.defaultReplyText !== 'string'
    ) {
      res.status(400).json({ error: 'defaultReplyText must be a string.' });
      return;
    }

    const updated = await store.updateAccountSettings(req.params.id, {
      isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
      defaultReplyEnabled:
        typeof body.defaultReplyEnabled === 'boolean' ? body.defaultReplyEnabled : undefined,
      defaultReplyText:
        typeof body.defaultReplyText === 'string' ? body.defaultReplyText : undefined,
      cooldownSeconds,
    });

    if (!updated) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    res.json({ account: toPublicAccount(updated) });
  }));

  router.post('/accounts/:id/refresh-token', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    try {
      if (account.tokenExpiresAt === 0 || account.authMode === 'unified') {
        res.json({
          account: toPublicAccount(account),
          refreshed: false,
          message: 'System-user access tokens from Unified Login do not expire.',
        });
        return;
      }
      const currentToken = decryptToken(account.accessTokenEnc, encryptionKey);
      if (account.tokenExpiresAt <= Date.now()) {
        res.status(400).json({
          error: 'Stored Instagram access token has already expired. Reconnect via OAuth.',
        });
        return;
      }
      const refreshed = await igApi.refreshLongLivedToken(currentToken);
      const nextExpiresAt = Date.now() + refreshed.expiresInSeconds * 1000;
      await store.updateAccountToken(
        account.id,
        encryptToken(refreshed.accessToken, encryptionKey),
        nextExpiresAt
      );
      const updated = (await store.getAccountById(account.id))!;
      res.json({ account: toPublicAccount(updated) });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to refresh Instagram token.',
      });
    }
  }));

  router.post('/accounts/:id/subscribe', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    try {
      const { accessToken } = await getValidAccountToken({
        account,
        store,
        igApi,
        encryptionKey,
      });
      const subscribed = await igApi.subscribeAppToWebhooks(
        account.igUserId,
        accessToken,
        account.authMode
      );
      res.json({ subscribed });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to subscribe account to webhooks.',
      });
    }
  }));

  router.delete('/accounts/:id', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const deleted = await store.deleteAccount(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (req.auth?.role === 'user' && req.auth.allowedAccountIds) {
      const remaining = Array.from(req.auth.allowedAccountIds).filter((id) => id !== req.params.id);
      if (remaining.length === 0) {
        clearSessionCookie(res, 'instagram');
      } else {
        const nextToken = createSessionToken(config.oauthStateSecret, remaining);
        const isHttps = config.publicBaseUrl.startsWith('https://') || req.secure;
        res.setHeader(
          'Set-Cookie',
          `ig_session=${encodeURIComponent(nextToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${90 * 24 * 60 * 60}${isHttps ? '; Secure' : ''}`
        );
      }
    }
    res.json({ deleted: true });
  }));

  router.get('/accounts/:id/rules', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({ rules: await store.listRules(account.id) });
  }));

  router.post('/accounts/:id/rules', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Untitled Rule';
    const matchType = body.matchType as RuleMatchType;
    if (!VALID_MATCH_TYPES.has(matchType)) {
      res.status(400).json({
        error: 'matchType must be one of: exact, contains, starts_with, regex.',
      });
      return;
    }

    const keywords = parseKeywords(body.keywords);
    const replyText = typeof body.replyText === 'string' ? body.replyText : '';
    const validationErr = validateRuleInput({ matchType, keywords, replyText });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }

    const priority =
      body.priority !== undefined && Number.isFinite(Number(body.priority))
        ? Math.floor(Number(body.priority))
        : 100;

    const publicReplyText =
      typeof body.publicReplyText === 'string' && body.publicReplyText.trim()
        ? body.publicReplyText.trim()
        : null;
    const channels = parseChannels(body.channels);
    const targetMediaId =
      typeof body.targetMediaId === 'string' && body.targetMediaId.trim()
        ? body.targetMediaId.trim()
        : null;
    const requireFollow = body.requireFollow === true;
    const followPromptText =
      typeof body.followPromptText === 'string' && body.followPromptText.trim()
        ? body.followPromptText.trim()
        : null;

    const rule = await store.createRule({
      accountId: account.id,
      name,
      matchType,
      keywords,
      replyText,
      publicReplyText,
      channels,
      targetMediaId,
      requireFollow,
      followPromptText,
      quickReplies: parseQuickReplies(body.quickReplies),
      priority,
      caseSensitive: body.caseSensitive === true,
      isActive: body.isActive !== false,
    });

    res.status(201).json({ rule });
  }));

  router.patch('/accounts/:id/rules/:ruleId', asyncHandler(async (req: Request, res: Response) => {
    const existing = await store.getRuleById(req.params.ruleId, req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Rule not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const matchType =
      body.matchType !== undefined ? (body.matchType as RuleMatchType) : existing.matchType;
    if (!VALID_MATCH_TYPES.has(matchType)) {
      res.status(400).json({
        error: 'matchType must be one of: exact, contains, starts_with, regex.',
      });
      return;
    }

    const keywords =
      body.keywords !== undefined ? parseKeywords(body.keywords) : existing.keywords;
    const replyText =
      typeof body.replyText === 'string' ? body.replyText : existing.replyText;

    const validationErr = validateRuleInput({ matchType, keywords, replyText });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }

    const updated = await store.updateRule(req.params.ruleId, req.params.id, {
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined,
      matchType,
      keywords,
      replyText,
      publicReplyText:
        body.publicReplyText !== undefined
          ? (typeof body.publicReplyText === 'string' && body.publicReplyText.trim()
              ? body.publicReplyText.trim()
              : null)
          : undefined,
      channels: body.channels !== undefined ? parseChannels(body.channels) : undefined,
      targetMediaId:
        body.targetMediaId !== undefined
          ? (typeof body.targetMediaId === 'string' && body.targetMediaId.trim()
              ? body.targetMediaId.trim()
              : null)
          : undefined,
      requireFollow: typeof body.requireFollow === 'boolean' ? body.requireFollow : undefined,
      followPromptText:
        body.followPromptText !== undefined
          ? (typeof body.followPromptText === 'string' && body.followPromptText.trim()
              ? body.followPromptText.trim()
              : null)
          : undefined,
      quickReplies:
        body.quickReplies !== undefined ? parseQuickReplies(body.quickReplies) : undefined,
      priority:
        body.priority !== undefined && Number.isFinite(Number(body.priority))
          ? Math.floor(Number(body.priority))
          : undefined,
      caseSensitive:
        typeof body.caseSensitive === 'boolean' ? body.caseSensitive : undefined,
      isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
    });

    res.json({ rule: updated });
  }));

  router.delete('/accounts/:id/rules/:ruleId', asyncHandler(async (req: Request, res: Response) => {
    const deleted = await store.deleteRule(req.params.ruleId, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Rule not found.' });
      return;
    }
    res.json({ deleted: true });
  }));

  router.post('/accounts/:id/test-match', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    if (!text.trim()) {
      res.status(400).json({ error: 'text is required.' });
      return;
    }

    const rawChannel = typeof req.body?.channel === 'string' ? req.body.channel : 'dm';
    const channel: RuleChannel = VALID_RULE_CHANNELS.has(rawChannel as RuleChannel)
      ? (rawChannel as RuleChannel)
      : 'dm';
    const rules = await store.listRules(account.id);
    const match = matchRule(text, rules, account, { channel });
    res.json({
      matched: match !== null,
      kind: match?.kind ?? null,
      matchedKeyword: match?.matchedKeyword ?? null,
      rule: match?.rule ?? null,
      replyText: match?.replyText ?? null,
      publicReplyText: match?.publicReplyText ?? null,
      requireFollow: match?.rule?.requireFollow ?? false,
      followPromptText: match?.rule?.followPromptText ?? null,
      quickReplies: match?.quickReplies ?? [],
    });
  }));

  router.get('/accounts/:id/media', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    try {
      const { accessToken } = await getValidAccountToken({
        account,
        store,
        igApi,
        encryptionKey,
      });
      const limit = Number.parseInt(String(req.query.limit ?? '18'), 10);
      const media = await igApi.listRecentMedia({
        igUserId: account.igUserId,
        accessToken,
        authMode: account.authMode,
        limit: Number.isFinite(limit) ? limit : 18,
      });
      res.json({ media });
    } catch (err) {
      res.json({
        media: [],
        warning:
          err instanceof Error
            ? err.message
            : 'Could not load Instagram media. Check that instagram_basic permission is granted.',
      });
    }
  }));

  router.get('/accounts/:id/stories', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    try {
      const { accessToken } = await getValidAccountToken({
        account,
        store,
        igApi,
        encryptionKey,
      });
      const stories = await igApi.listActiveStories({
        igUserId: account.igUserId,
        accessToken,
        authMode: account.authMode,
      });
      res.json({ stories });
    } catch (err) {
      res.json({
        stories: [],
        warning:
          err instanceof Error
            ? err.message
            : 'Could not load active Instagram stories. Check that instagram_basic permission is granted.',
      });
    }
  }));

  router.get('/accounts/:id/logs', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const limit = Number.parseInt(String(req.query.limit ?? '50'), 10);
    const logs = await store.listMessageLogs(account.id, Number.isFinite(limit) ? limit : 50);
    res.json({ logs });
  }));

  router.delete('/accounts/:id/logs/:logId', asyncHandler(async (req: Request, res: Response) => {
    const deleted = await store.deleteMessageLog(req.params.logId, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Log entry not found.' });
      return;
    }
    res.json({ deleted: true });
  }));

  router.delete('/accounts/:id/logs', asyncHandler(async (req: Request, res: Response) => {
    const account = await store.getAccountById(req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const deletedCount = await store.clearMessageLogs(account.id);
    res.json({ deleted: true, deletedCount });
  }));

  return router;
}
