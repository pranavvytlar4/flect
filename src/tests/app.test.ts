import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, it } from 'node:test';
import { createApp } from '../app';
import type { AppConfig } from '../config';
import {
  createSignedState,
  decryptToken,
  encryptToken,
  parseEncryptionKey,
  verifyMetaSignature,
  verifySignedState,
} from '../crypto';
import { matchRule, validateRuleInput } from '../services/ruleEngine';
import type { RuleRecord } from '../types';

function makeTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    publicBaseUrl: 'http://localhost:3000',
    authMode: 'instagram_login',
    instagramAppId: 'test-ig-app-id',
    instagramAppSecret: 'test-ig-app-secret',
    metaConfigId: '',
    instagramRedirectUri: 'http://localhost:3000/auth/instagram/callback',
    graphApiVersion: 'v22.0',
    webhookVerifyToken: 'test-verify-token',
    adminApiKey: 'test-admin-key',
    tokenEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    oauthStateSecret: 'test-oauth-state-secret',
    googleClientId: '',
    googleClientSecret: '',
    googleRedirectUri: 'http://localhost:3000/auth/youtube/callback',
    databaseUrl: '',
    databasePath: ':memory:',
    ...overrides,
  };
}

function signWebhookBody(rawBody: string, secret: string): string {
  const hex = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return `sha256=${hex}`;
}

describe('crypto helpers', () => {
  it('encrypts and decrypts tokens with AES-256-GCM', () => {
    const key = parseEncryptionKey(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    );
    const enc = encryptToken('secret-ig-token-123', key);
    assert.ok(enc.startsWith('enc:v1:'));
    assert.ok(!enc.includes('secret-ig-token-123'));
    assert.equal(decryptToken(enc, key), 'secret-ig-token-123');
  });

  it('verifies X-Hub-Signature-256 safely', () => {
    const body = Buffer.from('{"object":"instagram"}', 'utf8');
    const sig = signWebhookBody(body.toString('utf8'), 'my-secret');
    assert.equal(verifyMetaSignature(body, sig, 'my-secret'), true);
    assert.equal(verifyMetaSignature(body, sig, 'wrong-secret'), false);
    assert.equal(verifyMetaSignature(body, 'sha256=bad', 'my-secret'), false);
  });

  it('creates and validates HMAC-signed OAuth state tokens', () => {
    const token = createSignedState('state-secret', { source: 'web' }, 60_000);
    const parsed = verifySignedState(token, 'state-secret');
    assert.ok(parsed);
    assert.equal(parsed.source, 'web');
    assert.equal(verifySignedState(token, 'wrong-secret'), null);

    const expired = createSignedState('state-secret', {}, -1000);
    assert.equal(verifySignedState(expired, 'state-secret'), null);
  });
});

describe('rule engine', () => {
  const baseRule = (partial: Partial<RuleRecord>): RuleRecord => ({
    id: 'r1',
    accountId: 'a1',
    name: 'Rule',
    matchType: 'contains',
    keywords: ['help'],
    replyText: 'Hi from @{{username}} ({{keyword}})',
    publicReplyText: null,
    channels: ['dm'],
    targetMediaId: null,
    requireFollow: false,
    followPromptText: null,
    quickReplies: [],
    priority: 10,
    caseSensitive: false,
    isActive: true,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  });

  it('matches by priority and renders template placeholders', () => {
    const rules = [
      baseRule({ id: 'low', name: 'Low', priority: 50, matchType: 'contains', keywords: ['price'], replyText: 'Generic price' }),
      baseRule({ id: 'high', name: 'High', priority: 5, matchType: 'exact', keywords: ['price'], replyText: 'Exact price for @{{username}}: {{keyword}}' }),
    ];

    const res = matchRule('  PRICE ', rules, {
      username: 'myshop',
      defaultReplyEnabled: false,
      defaultReplyText: '',
    });

    assert.ok(res);
    assert.equal(res.kind, 'rule');
    assert.equal(res.rule?.id, 'high');
    assert.equal(res.replyText, 'Exact price for @myshop: price');
  });

  it('falls back to default reply only when enabled', () => {
    const res = matchRule('random question', [], {
      username: 'myshop',
      defaultReplyEnabled: true,
      defaultReplyText: 'Thanks for messaging @{{username}}!',
    });
    assert.ok(res);
    assert.equal(res.kind, 'default');
    assert.equal(res.replyText, 'Thanks for messaging @myshop!');
  });

  it('rejects invalid or unsafe regex patterns', () => {
    assert.ok(validateRuleInput({ matchType: 'regex', keywords: ['(a+)+'], replyText: 'hi' }));
    assert.ok(validateRuleInput({ matchType: 'regex', keywords: ['[unclosed'], replyText: 'hi' }));
    assert.equal(
      validateRuleInput({ matchType: 'regex', keywords: ['^order\\s+#?\\d+$'], replyText: 'Checking order!' }),
      null
    );
  });
});

describe('multi-tenant OAuth, webhooks, and admin API integration', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function startTestServer(fetchImpl: typeof fetch, configOverrides: Partial<AppConfig> = {}) {
    const config = makeTestConfig(configOverrides);
    const ctx = createApp({ config, fetchImpl });
    await ctx.store.init();
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = ctx.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    cleanups.push(
      () =>
        new Promise<void>((resolve, reject) => {
          server.close((err) => {
            void ctx.store.close().finally(() => {
              if (err) reject(err);
              else resolve();
            });
          });
        })
    );

    return { baseUrl, ctx, config };
  }

  it('handles full OAuth connect -> webhook verify -> DM auto-reply -> dedup -> cooldown', async () => {
    const sentMessages: Array<{ url: string; body: Record<string, unknown>; auth: string | null }> = [];
    let refreshCalls = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url === 'https://api.instagram.com/oauth/access_token') {
        return new Response(JSON.stringify({ access_token: 'short-tok-1', user_id: '178414000001' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://graph.instagram.com/access_token')) {
        return new Response(
          JSON.stringify({ access_token: 'long-tok-1', token_type: 'bearer', expires_in: 5184000 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('https://graph.instagram.com/refresh_access_token')) {
        refreshCalls += 1;
        return new Response(
          JSON.stringify({ access_token: 'long-tok-refreshed', token_type: 'bearer', expires_in: 5184000 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('https://graph.instagram.com/v22.0/me')) {
        return new Response(
          JSON.stringify({ id: '9990001', user_id: '178414000001', username: 'acme_store', account_type: 'BUSINESS' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/subscribed_apps')) {
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/178414000001/messages')) {
        const headers = new Headers(init?.headers);
        sentMessages.push({
          url,
          body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>,
          auth: headers.get('authorization'),
        });
        return new Response(
          JSON.stringify({ recipient_id: 'igsid-user-42', message_id: 'm_reply_1' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected fetch URL in test: ${url}`);
    };

    const { baseUrl, ctx, config } = await startTestServer(mockFetch);

    // 0. Health, Home landing page, and Dashboard static HTML
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('FLECT — Creator Automation Platform'));
    const dashRes = await fetch(`${baseUrl}/dashboard`);
    assert.equal(dashRes.status, 200);
    const dashHtml = await dashRes.text();
    assert.ok(dashHtml.includes('Instagram DM Automation Dashboard'));

    // 1. Start OAuth connect
    const connectRes = await fetch(`${baseUrl}/auth/instagram/connect?format=json`);
    assert.equal(connectRes.status, 200);
    const { url: authUrl } = (await connectRes.json()) as { url: string };
    const parsedAuth = new URL(authUrl);
    assert.equal(parsedAuth.origin + parsedAuth.pathname, 'https://www.instagram.com/oauth/authorize');
    assert.ok((parsedAuth.searchParams.get('scope') || '').includes('instagram_business_manage_comments'));
    const state = parsedAuth.searchParams.get('state')!;
    assert.ok(state);

    // 2. Complete OAuth callback
    const cbRes = await fetch(
      `${baseUrl}/auth/instagram/callback?code=sample-code&state=${encodeURIComponent(state)}&format=json`
    );
    assert.equal(cbRes.status, 200);
    const cbJson = (await cbRes.json()) as {
      connected: boolean;
      isNew: boolean;
      webhookSubscribed: boolean;
      account: { id: string; igUserId: string; username: string };
    };
    assert.equal(cbJson.connected, true);
    assert.equal(cbJson.isNew, true);
    assert.equal(cbJson.webhookSubscribed, true);
    assert.equal(cbJson.account.username, 'acme_store');

    // Verify stored token is encrypted at rest
    const storedAccount = (await ctx.store.getAccountById(cbJson.account.id))!;
    assert.ok(storedAccount.accessTokenEnc.startsWith('enc:v1:'));

    // 3. Admin API auth check & create custom rule
    const unauthRes = await fetch(`${baseUrl}/api/accounts`);
    assert.equal(unauthRes.status, 401);

    const createRuleRes = await fetch(
      `${baseUrl}/api/accounts/${cbJson.account.id}/rules`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.adminApiKey,
        },
        body: JSON.stringify({
          name: 'Pricing Rule',
          matchType: 'contains',
          keywords: ['price', 'cost'],
          replyText: 'Plans start at $19/mo at @{{username}}!',
          priority: 1,
        }),
      }
    );
    assert.equal(createRuleRes.status, 201);

    // 4. Meta Webhook verification handshake
    const verifyRes = await fetch(
      `${baseUrl}/webhook/instagram?hub.mode=subscribe&hub.verify_token=${config.webhookVerifyToken}&hub.challenge=challenge-123`
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(await verifyRes.text(), 'challenge-123');

    // 5. Reject unsigned webhook POST
    const badSigRes = await fetch(`${baseUrl}/webhook/instagram`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) },
      body: JSON.stringify({ object: 'instagram', entry: [] }),
    });
    assert.equal(badSigRes.status, 401);

    // 6. Send valid incoming DM webhook ("what is the price?")
    const dmPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '178414000001',
          time: Date.now(),
          messaging: [
            {
              sender: { id: 'igsid-user-42' },
              recipient: { id: '178414000001' },
              timestamp: Date.now(),
              message: { mid: 'mid-100', text: 'Hi, what is the price?' },
            },
            // Echo message from business account should be ignored
            {
              sender: { id: '178414000001' },
              recipient: { id: 'igsid-user-42' },
              timestamp: Date.now(),
              message: { is_echo: true, mid: 'mid-echo', text: 'Earlier reply' },
            },
          ],
        },
      ],
    });

    const dmRes = await fetch(`${baseUrl}/webhook/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hub-signature-256': signWebhookBody(dmPayload, config.instagramAppSecret),
      },
      body: dmPayload,
    });
    assert.equal(dmRes.status, 200);
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].auth, 'Bearer long-tok-1');
    assert.deepEqual(sentMessages[0].body, {
      recipient: { id: 'igsid-user-42' },
      message: { text: 'Plans start at $19/mo at @acme_store!' },
    });

    // 7. Replay the same webhook (duplicate mid-100) -> should NOT send again
    await fetch(`${baseUrl}/webhook/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hub-signature-256': signWebhookBody(dmPayload, config.instagramAppSecret),
      },
      body: dmPayload,
    });
    assert.equal(sentMessages.length, 1);

    // 8. Different mid from same sender within 10s cooldown -> skipped_cooldown
    const secondPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '178414000001',
          time: Date.now(),
          messaging: [
            {
              sender: { id: 'igsid-user-42' },
              recipient: { id: '178414000001' },
              timestamp: Date.now(),
              message: { mid: 'mid-101', text: 'Hello again' },
            },
          ],
        },
      ],
    });
    await fetch(`${baseUrl}/webhook/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hub-signature-256': signWebhookBody(secondPayload, config.instagramAppSecret),
      },
      body: secondPayload,
    });
    assert.equal(sentMessages.length, 1);

    // 9. Verify activity logs and dry-run test-match endpoint
    const logsRes = await fetch(`${baseUrl}/api/accounts/${cbJson.account.id}/logs`, {
      headers: { 'x-api-key': config.adminApiKey },
    });
    assert.equal(logsRes.status, 200);
    const { logs } = (await logsRes.json()) as {
      logs: Array<{ status: string; incomingMid: string }>;
    };
    assert.equal(logs.length, 2);
    assert.equal(logs[0].status, 'skipped_cooldown');
    assert.equal(logs[1].status, 'replied');

    const dryRunRes = await fetch(`${baseUrl}/api/accounts/${cbJson.account.id}/test-match`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.adminApiKey,
      },
      body: JSON.stringify({ text: 'hello' }),
    });
    assert.equal(dryRunRes.status, 200);
    const dryRun = (await dryRunRes.json()) as { matched: boolean; replyText: string };
    assert.equal(dryRun.matched, true);
    assert.ok(dryRun.replyText.includes('@acme_store'));

    // 10. Manual token refresh invokes refresh_access_token once and updates encrypted token
    const refreshRes = await fetch(`${baseUrl}/api/accounts/${cbJson.account.id}/refresh-token`, {
      method: 'POST',
      headers: { 'x-api-key': config.adminApiKey },
    });
    assert.equal(refreshRes.status, 200);
    assert.equal(refreshCalls, 1);
    const refreshedAccount = (await ctx.store.getAccountById(cbJson.account.id))!;
    assert.equal(
      decryptToken(refreshedAccount.accessTokenEnc, ctx.encryptionKey),
      'long-tok-refreshed'
    );

    // 11. Quick-reply payload triggers starter Welcome rule and sends quick_replies
    const qrPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '178414000001',
          time: Date.now(),
          messaging: [
            {
              sender: { id: 'igsid-user-99' },
              recipient: { id: '178414000001' },
              timestamp: Date.now(),
              message: {
                mid: 'mid-qr-1',
                text: 'Main Menu',
                quick_reply: { payload: 'menu' },
              },
            },
            // Message older than 24h should be skipped
            {
              sender: { id: 'igsid-user-old' },
              recipient: { id: '178414000001' },
              timestamp: Date.now() - 25 * 60 * 60 * 1000,
              message: { mid: 'mid-old-1', text: 'price' },
            },
          ],
        },
      ],
    });
    const qrRes = await fetch(`${baseUrl}/webhook/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hub-signature-256': signWebhookBody(qrPayload, config.instagramAppSecret),
      },
      body: qrPayload,
    });
    assert.equal(qrRes.status, 200);
    assert.equal(sentMessages.length, 2);
    assert.equal(sentMessages[1].auth, 'Bearer long-tok-refreshed');
    const msgPayload = sentMessages[1].body.message as {
      text: string;
      quick_replies?: Array<{ content_type: string; title: string; payload: string }>;
    };
    assert.ok(Array.isArray(msgPayload.quick_replies));
    assert.equal(msgPayload.quick_replies?.length, 2);

    // 12. Pausing account skips outgoing replies cleanly
    await fetch(`${baseUrl}/api/accounts/${cbJson.account.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.adminApiKey,
      },
      body: JSON.stringify({ isActive: false }),
    });
    const pausedPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '178414000001',
          time: Date.now(),
          messaging: [
            {
              sender: { id: 'igsid-user-100' },
              recipient: { id: '178414000001' },
              timestamp: Date.now(),
              message: { mid: 'mid-paused-1', text: 'price' },
            },
          ],
        },
      ],
    });
    await fetch(`${baseUrl}/webhook/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hub-signature-256': signWebhookBody(pausedPayload, config.instagramAppSecret),
      },
      body: pausedPayload,
    });
    assert.equal(sentMessages.length, 2);
  });

  it('supports Meta Unified Login (config_id, SUAT token, graph.facebook.com)', async () => {
    const sentMessages: Array<{ url: string; body: Record<string, unknown> }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.startsWith('https://graph.facebook.com/v22.0/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'suat-token-123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://graph.facebook.com/v22.0/me/assigned_instagram_accounts')) {
        return new Response(
          JSON.stringify({
            data: [{ id: '178414999999', username: 'unified_shop' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/178414999999/subscribed_apps')) {
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://graph.facebook.com/v22.0/178414999999/messages') {
        sentMessages.push({
          url,
          body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>,
        });
        return new Response(
          JSON.stringify({ recipient_id: 'igsid-u-1', message_id: 'm_u_1' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected fetch URL in Unified Login test: ${url}`);
    };

    const { baseUrl, ctx, config } = await startTestServer(mockFetch, {
      authMode: 'unified',
      metaConfigId: 'cfg-987654321',
    });

    const connectRes = await fetch(`${baseUrl}/auth/instagram/connect?format=json`);
    assert.equal(connectRes.status, 200);
    const { url: authUrl } = (await connectRes.json()) as { url: string };
    const parsedAuth = new URL(authUrl);
    assert.equal(parsedAuth.origin + parsedAuth.pathname, 'https://www.facebook.com/dialog/oauth');
    assert.equal(parsedAuth.searchParams.get('config_id'), 'cfg-987654321');
    const state = parsedAuth.searchParams.get('state')!;

    const cbRes = await fetch(
      `${baseUrl}/auth/instagram/callback?code=u-code&state=${encodeURIComponent(state)}&format=json`
    );
    assert.equal(cbRes.status, 200);
    const cbJson = (await cbRes.json()) as {
      connected: boolean;
      account: { id: string; igUserId: string; username: string; authMode: string; tokenExpiresAt: number };
    };
    assert.equal(cbJson.connected, true);
    assert.equal(cbJson.account.authMode, 'unified');
    assert.equal(cbJson.account.tokenExpiresAt, 0);
    assert.equal(cbJson.account.username, 'unified_shop');

    const stored = (await ctx.store.getAccountById(cbJson.account.id))!;
    assert.equal(decryptToken(stored.accessTokenEnc, ctx.encryptionKey), 'suat-token-123');

    const dmPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '178414999999',
          time: Date.now(),
          messaging: [
            {
              sender: { id: 'igsid-u-1' },
              recipient: { id: '178414999999' },
              timestamp: Date.now(),
              message: { mid: 'mid-u-1', text: 'hi' },
            },
          ],
        },
      ],
    });
    const dmRes = await fetch(`${baseUrl}/webhook/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hub-signature-256': signWebhookBody(dmPayload, config.instagramAppSecret),
      },
      body: dmPayload,
    });
    assert.equal(dmRes.status, 200);
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].url, 'https://graph.facebook.com/v22.0/178414999999/messages');
  });

  it('provides public legal/data-deletion routes and scoped self-serve user sessions', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://graph.facebook.com/v22.0/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'public-user-suat' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://graph.facebook.com/v22.0/me/assigned_instagram_accounts')) {
        return new Response(
          JSON.stringify({ data: [{ id: '178414777777', username: 'public_creator' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/subscribed_apps')) {
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const { baseUrl, ctx, config } = await startTestServer(mockFetch, {
      authMode: 'unified',
      metaConfigId: 'cfg-public',
    });

    // Seed an unrelated tenant account owned by someone else
    const { account: otherAccount } = await ctx.store.upsertAccount({
      igUserId: '178414888888',
      username: 'other_tenant',
      authMode: 'unified',
      accessTokenEnc: 'plain:tok',
      tokenExpiresAt: 0,
    });

    // 1. Public legal pages
    for (const path of ['/privacy', '/terms', '/data-deletion']) {
      const r = await fetch(`${baseUrl}${path}`);
      assert.equal(r.status, 200);
      assert.ok((await r.text()).length > 100);
    }

    // 2. Browser OAuth callback sets HttpOnly ig_session cookie
    const connectRes = await fetch(`${baseUrl}/auth/instagram/connect?format=json`);
    const { url: authUrl } = (await connectRes.json()) as { url: string };
    const state = new URL(authUrl).searchParams.get('state')!;

    const cbRes = await fetch(
      `${baseUrl}/auth/instagram/callback?code=pub-code&state=${encodeURIComponent(state)}`,
      { redirect: 'manual' }
    );
    assert.equal(cbRes.status, 302);
    assert.equal(cbRes.headers.get('location'), '/dashboard?platform=instagram');
    const setCookie = cbRes.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('ig_session='));
    const cookiePair = setCookie.split(';')[0];

    // 3. Authenticated user sees only their own account and gets 403 on other tenant
    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookiePair } });
    assert.equal(meRes.status, 200);
    const me = (await meRes.json()) as { role: string; accountIds: string[] };
    assert.equal(me.role, 'user');
    assert.equal(me.accountIds.length, 1);
    const ownId = me.accountIds[0];

    const listRes = await fetch(`${baseUrl}/api/accounts`, { headers: { Cookie: cookiePair } });
    assert.equal(listRes.status, 200);
    const { accounts } = (await listRes.json()) as { accounts: Array<{ id: string }> };
    assert.equal(accounts.length, 1);
    assert.equal(accounts[0].id, ownId);

    const forbiddenRes = await fetch(`${baseUrl}/api/accounts/${otherAccount.id}`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(forbiddenRes.status, 403);

    const ruleRes = await fetch(`${baseUrl}/api/accounts/${ownId}/rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({
        name: 'Public User Rule',
        matchType: 'contains',
        keywords: ['hello'],
        replyText: 'Hi!',
      }),
    });
    assert.equal(ruleRes.status, 201);

    // 4. Meta Data Deletion Callback deletes user's account and returns confirmation URL
    const payloadB64 = Buffer.from(
      JSON.stringify({ user_id: '178414777777', algorithm: 'HMAC-SHA256' }),
      'utf8'
    ).toString('base64url');
    const sigB64 = crypto
      .createHmac('sha256', config.instagramAppSecret)
      .update(payloadB64)
      .digest('base64url');
    const delRes = await fetch(`${baseUrl}/data-deletion/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ signed_request: `${sigB64}.${payloadB64}` }).toString(),
    });
    assert.equal(delRes.status, 200);
    const delJson = (await delRes.json()) as { url: string; confirmation_code: string };
    assert.ok(delJson.confirmation_code.startsWith('del_'));
    assert.equal(await ctx.store.getAccountById(ownId), null);

    // 5. Logout clears cookie
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookiePair },
    });
    assert.equal(logoutRes.status, 200);
    assert.ok((logoutRes.headers.get('set-cookie') || '').includes('Max-Age=0'));
  });

  it('handles Instagram comments (public + DM), story mentions, YouTube polling, and unified analytics', async () => {
    const publicReplies: Array<{ url: string; body: Record<string, unknown> }> = [];
    const privateReplies: Array<{ url: string; body: Record<string, unknown> }> = [];
    const ytReplies: Array<{ url: string; body: Record<string, unknown> }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const bodyStr = init?.body ? String(init.body) : '';
      const parsedBody = bodyStr ? (JSON.parse(bodyStr) as Record<string, unknown>) : {};

      if (url.includes('/cmt_100/replies')) {
        publicReplies.push({ url, body: parsedBody });
        return new Response(JSON.stringify({ id: 'reply_pub_1' }), { status: 200 });
      }
      if (url.includes('/messages')) {
        privateReplies.push({ url, body: parsedBody });
        return new Response(JSON.stringify({ recipient_id: 'ig_user', message_id: 'mid_out_1' }), { status: 200 });
      }
      if (url.includes('youtube/v3/commentThreads')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                snippet: {
                  videoId: 'vid_1',
                  topLevelComment: {
                    id: 'yt_cmt_1',
                    snippet: {
                      textOriginal: 'Can you share the link please?',
                      authorDisplayName: 'Alex',
                      authorChannelId: { value: 'UC_VIEWER' },
                      publishedAt: new Date().toISOString(),
                    },
                  },
                },
              },
              {
                snippet: {
                  videoId: 'vid_1',
                  topLevelComment: {
                    id: 'yt_cmt_own',
                    snippet: {
                      textOriginal: 'Thanks for watching! link below',
                      authorDisplayName: 'MyChannel',
                      authorChannelId: { value: 'UC_MINE' },
                      publishedAt: new Date().toISOString(),
                    },
                  },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('youtube/v3/comments')) {
        ytReplies.push({ url, body: parsedBody });
        return new Response(JSON.stringify({ id: 'yt_reply_1' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: `Unexpected ${url}` }), { status: 500 });
    };

    const { baseUrl, ctx, config } = await startTestServer(mockFetch, {
      authMode: 'unified',
      metaConfigId: 'cfg-mc',
      googleClientId: 'g-id',
      googleClientSecret: 'g-sec',
    });

    const { account } = await ctx.store.upsertAccount({
      igUserId: '178414555555',
      username: 'flect_brand',
      authMode: 'unified',
      accessTokenEnc: 'plain:ig-tok',
      tokenExpiresAt: 0,
    });

    // Create Comment -> DM rule and Story Mention rule
    await ctx.store.createRule({
      accountId: account.id,
      name: 'Comment Link',
      matchType: 'contains',
      keywords: ['link'],
      channels: ['comment'],
      publicReplyText: 'Sent you a DM {{username}}!',
      replyText: 'Here is the link {{username}}!',
      priority: 10,
      isActive: true,
    });
    await ctx.store.createRule({
      accountId: account.id,
      name: 'Story Shoutout',
      matchType: 'contains',
      keywords: ['story_mention'],
      channels: ['mention'],
      replyText: 'Thanks for tagging us!',
      priority: 10,
      isActive: true,
    });

    // 1. IG Comment webhook (public reply + private DM)
    const commentBody = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '178414555555',
          changes: [
            {
              field: 'comments',
              value: {
                id: 'cmt_100',
                text: 'link please!',
                from: { id: 'viewer_1', username: 'sam' },
              },
            },
          ],
        },
      ],
    });
    const cmtRes = await fetch(`${baseUrl}/webhook/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookBody(commentBody, config.instagramAppSecret),
      },
      body: commentBody,
    });
    assert.equal(cmtRes.status, 200);
    assert.equal(publicReplies.length, 1);
    assert.equal(publicReplies[0].body.message, 'Sent you a DM sam!');
    assert.equal(privateReplies.length, 1);
    assert.deepEqual(privateReplies[0].body.recipient, { comment_id: 'cmt_100' });

    // 2. IG Story Mention webhook
    const mentionBody = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '178414555555',
          messaging: [
            {
              sender: { id: 'viewer_2' },
              timestamp: Date.now(),
              message: {
                mid: 'mid_mention_1',
                attachments: [{ type: 'story_mention', payload: { url: 'https://cdn.example/s.jpg' } }],
              },
            },
          ],
        },
      ],
    });
    const mntRes = await fetch(`${baseUrl}/webhook/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookBody(mentionBody, config.instagramAppSecret),
      },
      body: mentionBody,
    });
    assert.equal(mntRes.status, 200);
    assert.equal(privateReplies.length, 2);

    // 3. YouTube channel + manual poll
    const { channel } = await ctx.store.upsertYouTubeChannel({
      channelId: 'UC_MINE',
      title: 'FLECT Channel',
      handle: '@flect',
      accessTokenEnc: 'plain:yt-tok',
      refreshTokenEnc: 'plain:yt-ref',
      tokenExpiresAt: Date.now() + 3600_000,
    });
    await ctx.store.seedDefaultYouTubeRulesIfEmpty(channel.id);

    const pollRes = await fetch(`${baseUrl}/api/youtube/channels/${channel.id}/poll`, {
      method: 'POST',
      headers: { 'x-api-key': config.adminApiKey },
    });
    assert.equal(pollRes.status, 200);
    const pollJson = (await pollRes.json()) as { result: { replied: number; skippedOwn: number } };
    assert.equal(pollJson.result.replied, 1);
    assert.equal(pollJson.result.skippedOwn, 1);
    assert.equal(ytReplies.length, 1);

    // Second poll deduplicates
    const pollRes2 = await fetch(`${baseUrl}/api/youtube/channels/${channel.id}/poll`, {
      method: 'POST',
      headers: { 'x-api-key': config.adminApiKey },
    });
    const pollJson2 = (await pollRes2.json()) as { result: { replied: number; skippedDuplicate: number } };
    assert.equal(pollJson2.result.replied, 0);
    assert.equal(pollJson2.result.skippedDuplicate, 1);

    // 4. Unified analytics aggregates IG comments, IG mentions, and YouTube comments
    const anRes = await fetch(`${baseUrl}/api/analytics?days=14`, {
      headers: { 'x-api-key': config.adminApiKey },
    });
    assert.equal(anRes.status, 200);
    const an = (await anRes.json()) as {
      totals: { replied: number };
      byChannel: { ig_comment: number; ig_mention: number; yt_comment: number };
    };
    assert.equal(an.totals.replied, 3);
    assert.equal(an.byChannel.ig_comment, 1);
    assert.equal(an.byChannel.ig_mention, 1);
    assert.equal(an.byChannel.yt_comment, 1);
  });

  it('targets specific Instagram Reels and YouTube Shorts with priority over catch-all rules', async () => {
    const { extractYouTubeVideoId, matchSimpleRule } = await import('../services/ruleEngine');
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/Z2hsrrYcPkE'), 'Z2hsrrYcPkE');
    assert.equal(extractYouTubeVideoId('https://youtu.be/Z2hsrrYcPkE?si=abc'), 'Z2hsrrYcPkE');
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=Z2hsrrYcPkE'), 'Z2hsrrYcPkE');
    assert.equal(extractYouTubeVideoId('Z2hsrrYcPkE'), 'Z2hsrrYcPkE');
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/@pranavgaming26'), null);

    const ytRules = [
      {
        id: 'global',
        name: 'Global Hi',
        matchType: 'contains' as const,
        keywords: ['hi'],
        replyText: 'Global reply',
        targetVideoId: null,
        priority: 1,
        caseSensitive: false,
        isActive: true,
        createdAt: 1,
      },
      {
        id: 'short_a',
        name: 'Short A',
        matchType: 'contains' as const,
        keywords: ['hi'],
        replyText: 'Reply for Short A',
        targetVideoId: 'Z2hsrrYcPkE',
        priority: 100,
        caseSensitive: false,
        isActive: true,
        createdAt: 2,
      },
    ];

    assert.equal(matchSimpleRule('hi', ytRules, 'Sam', { targetVideoId: 'Z2hsrrYcPkE' })?.replyText, 'Reply for Short A');
    assert.equal(matchSimpleRule('hi', ytRules, 'Sam', { targetVideoId: 'OTHERVIDEO1' })?.replyText, 'Global reply');

    const igRules: RuleRecord[] = [
      {
        id: 'ig_global',
        accountId: 'a1',
        name: 'All Reels',
        matchType: 'contains',
        keywords: ['link'],
        replyText: 'Default Reel link',
        publicReplyText: null,
        channels: ['comment'],
        targetMediaId: null,
        requireFollow: false,
        followPromptText: null,
        quickReplies: [],
        priority: 1,
        caseSensitive: false,
        isActive: true,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'ig_reel_1',
        accountId: 'a1',
        name: 'Reel 1',
        matchType: 'contains',
        keywords: ['link'],
        replyText: 'Special Reel 1 link',
        publicReplyText: null,
        channels: ['comment'],
        targetMediaId: '180000111222',
        requireFollow: false,
        followPromptText: null,
        quickReplies: [],
        priority: 99,
        caseSensitive: false,
        isActive: true,
        createdAt: 2,
        updatedAt: 2,
      },
    ];

    assert.equal(
      matchRule('link', igRules, { username: 'me', defaultReplyEnabled: false, defaultReplyText: '' }, { channel: 'comment', targetMediaId: '180000111222' })?.replyText,
      'Special Reel 1 link'
    );
    assert.equal(
      matchRule('link', igRules, { username: 'me', defaultReplyEnabled: false, defaultReplyText: '' }, { channel: 'comment', targetMediaId: '999999999999' })?.replyText,
      'Default Reel link'
    );
  });

  it('enforces Instagram Follow Gate on Reels and unlocks once user follows', async () => {
    const config = makeTestConfig();
    const sentMessages: Array<{ recipientId?: string; commentId?: string; text: string; quickReplies?: Array<{ title: string; payload: string }> }> = [];
    const sentCommentReplies: Array<{ commentId: string; message: string }> = [];
    let userIsFollowing = false;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/replies')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { message: string };
        const m = url.match(/\/([^/]+)\/replies/);
        sentCommentReplies.push({ commentId: m ? m[1] : '', message: body.message });
        return new Response(JSON.stringify({ id: 'rep_1' }), { status: 200 });
      }
      if (url.includes('/messages')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          recipient: { id?: string; comment_id?: string };
          message: { text: string; quick_replies?: Array<{ title: string; payload: string }> };
        };
        sentMessages.push({
          recipientId: body.recipient.id,
          commentId: body.recipient.comment_id,
          text: body.message.text,
          quickReplies: body.message.quick_replies,
        });
        return new Response(JSON.stringify({ recipient_id: body.recipient.id || 'u1', message_id: 'm_out' }), { status: 200 });
      }
      if (url.includes('is_user_follow_business')) {
        return new Response(JSON.stringify({ username: 'viewer_1', is_user_follow_business: userIsFollowing }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    };

    const { app, store, encryptionKey } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const { account } = await store.upsertAccount({
        igUserId: 'ig_gate_1',
        username: 'creatorhub',
        authMode: 'instagram_login',
        accessTokenEnc: encryptToken('tok_gate', encryptionKey),
        tokenExpiresAt: Date.now() + 30 * 24 * 3600 * 1000,
      });

      const createRes = await fetch(`${baseUrl}/api/accounts/${account.id}/rules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.adminApiKey },
        body: JSON.stringify({
          name: 'Reel Link Gate',
          matchType: 'contains',
          keywords: ['link'],
          channels: ['dm', 'comment'],
          publicReplyText: 'Check your DMs!',
          replyText: 'Here is your unlocked link: https://example.com',
          requireFollow: true,
          followPromptText: 'Follow @{{username}} first, then tap below!',
        }),
      });
      assert.equal(createRes.status, 201);
      const { rule } = (await createRes.json()) as { rule: RuleRecord };
      assert.equal(rule.requireFollow, true);

      const postWebhook = async (payload: object) => {
        const raw = JSON.stringify(payload);
        return fetch(`${baseUrl}/webhook/instagram`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-hub-signature-256': signWebhookBody(raw, config.instagramAppSecret),
          },
          body: raw,
        });
      };

      // 1. User comments "link" on Reel -> sends public reply + private Follow Gate prompt (NOT reward)
      await postWebhook({
        object: 'instagram',
        entry: [
          {
            id: 'ig_gate_1',
            changes: [
              {
                field: 'comments',
                value: {
                  id: 'cmt_gate_1',
                  text: 'Send me the link!',
                  from: { id: 'viewer_igsid', username: 'viewer_1' },
                  media: { id: 'reel_99' },
                },
              },
            ],
          },
        ],
      });
      assert.equal(sentCommentReplies.length, 1);
      assert.equal(sentCommentReplies[0].message, 'Check your DMs!');
      assert.equal(sentMessages.length, 1);
      assert.equal(sentMessages[0].commentId, 'cmt_gate_1');
      assert.equal(sentMessages[0].text, 'Follow @creatorhub first, then tap below!');
      assert.equal(sentMessages[0].quickReplies?.[0]?.payload, `FLECT_VERIFY_FOLLOW:${rule.id}`);

      // 2. User taps button BEFORE following -> nudge with "Check again"
      await postWebhook({
        object: 'instagram',
        entry: [
          {
            id: 'ig_gate_1',
            messaging: [
              {
                sender: { id: 'viewer_igsid' },
                timestamp: Date.now(),
                message: {
                  mid: 'mid_verify_1',
                  text: 'Followed! Unlock',
                  quick_reply: { payload: `FLECT_VERIFY_FOLLOW:${rule.id}` },
                },
              },
            ],
          },
        ],
      });
      assert.equal(sentMessages.length, 2);
      assert.match(sentMessages[1].text, /haven't followed @creatorhub/i);

      // 3. User follows, then taps again immediately (cooldown bypassed) -> reward unlocked!
      userIsFollowing = true;
      await postWebhook({
        object: 'instagram',
        entry: [
          {
            id: 'ig_gate_1',
            messaging: [
              {
                sender: { id: 'viewer_igsid' },
                timestamp: Date.now(),
                message: {
                  mid: 'mid_verify_2',
                  text: 'Check again',
                  quick_reply: { payload: `FLECT_VERIFY_FOLLOW:${rule.id}` },
                },
              },
            ],
          },
        ],
      });
      assert.equal(sentMessages.length, 3);
      assert.equal(sentMessages[2].text, 'Here is your unlocked link: https://example.com');

      // 4. Direct DM from an already-following user -> reward sent immediately!
      await store.updateAccountSettings(account.id, { cooldownSeconds: 0 });
      await postWebhook({
        object: 'instagram',
        entry: [
          {
            id: 'ig_gate_1',
            messaging: [
              {
                sender: { id: 'viewer_igsid' },
                timestamp: Date.now(),
                message: {
                  mid: 'mid_dm_after_follow',
                  text: 'link please',
                },
              },
            ],
          },
        ],
      });
      assert.equal(sentMessages.length, 4);
      assert.equal(sentMessages[3].text, 'Here is your unlocked link: https://example.com');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });

  it('separates YouTube Videos, Shorts, and Lives via UULF/UUSH/UULV playlists', async () => {
    const { YouTubeApiClient } = await import('../services/youtubeApi');
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('playlistId=UULF_TEST')) {
        return new Response(
          JSON.stringify({
            items: [{ snippet: { title: 'Main Video', resourceId: { videoId: 'VID_1111111' } } }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('playlistId=UUSH_TEST')) {
        return new Response(
          JSON.stringify({
            items: [{ snippet: { title: 'Cool Short', resourceId: { videoId: 'SHT_2222222' } } }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('playlistId=UULV_TEST')) {
        return new Response(JSON.stringify({ error: { message: 'playlistNotFound' } }), { status: 404 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    };

    const yt = new YouTubeApiClient({
      clientId: 'cid',
      clientSecret: 'csec',
      redirectUri: 'http://localhost/cb',
      fetchImpl: fakeFetch,
    });
    const grouped = await yt.listCategorizedVideos('tok', 'UC_TEST', 12);
    assert.equal(grouped.videos.length, 1);
    assert.equal(grouped.videos[0].type, 'video');
    assert.equal(grouped.videos[0].url, 'https://www.youtube.com/watch?v=VID_1111111');
    assert.equal(grouped.shorts.length, 1);
    assert.equal(grouped.shorts[0].type, 'short');
    assert.equal(grouped.shorts[0].url, 'https://www.youtube.com/shorts/SHT_2222222');
    assert.equal(grouped.lives.length, 0);
  });

  it('returns public Instagram profile previews via official Graph API and protects session suggestions', async () => {
    const config = makeTestConfig({ authMode: 'unified', metaConfigId: 'cfg_1' });
    const fakeFetch: typeof fetch = async (input) => {
      const url = decodeURIComponent(String(input));
      if (url.includes('business_discovery.username(othercreator)')) {
        return new Response(
          JSON.stringify({
            business_discovery: {
              username: 'othercreator',
              name: 'Other Creator',
              profile_picture_url: 'https://cdn.example.com/pic.jpg',
              followers_count: 1200,
              media_count: 42,
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('fields=username,name,profile_picture_url')) {
        return new Response(
          JSON.stringify({
            username: 'pranavvaitla',
            name: 'Pranav',
            profile_picture_url: 'https://cdn.example.com/pranav.jpg',
            followers_count: 104,
            media_count: 7,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    };

    const { app, store, encryptionKey } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      await store.upsertAccount({
        igUserId: 'ig_pub_1',
        username: 'pranavvaitla',
        authMode: 'unified',
        accessTokenEnc: encryptToken('tok_pub', encryptionKey),
        tokenExpiresAt: 0,
      });

      const badRes = await fetch(`${baseUrl}/api/public/ig-lookup?username=bad%20name!`);
      assert.equal(badRes.status, 400);

      const selfRes = await fetch(`${baseUrl}/api/public/ig-lookup?username=pranavvaitla`);
      assert.equal(selfRes.status, 200);
      const selfData = (await selfRes.json()) as {
        found: boolean;
        profile: { name: string; profilePictureUrl: string; followersCount: number; mediaCount: number };
      };
      assert.equal(selfData.found, true);
      assert.equal(selfData.profile.name, 'Pranav');
      assert.equal(selfData.profile.profilePictureUrl, 'https://cdn.example.com/pranav.jpg');
      assert.equal(selfData.profile.followersCount, 104);
      assert.equal(selfData.profile.mediaCount, 7);

      const bdRes = await fetch(`${baseUrl}/api/public/ig-lookup?username=othercreator`);
      assert.equal(bdRes.status, 200);
      const bdData = (await bdRes.json()) as {
        found: boolean;
        profile: { username: string; followersCount: number };
      };
      assert.equal(bdData.found, true);
      assert.equal(bdData.profile.username, 'othercreator');
      assert.equal(bdData.profile.followersCount, 1200);

      // Unauthenticated suggestion endpoint must never expose tenant accounts
      const sugRes = await fetch(`${baseUrl}/api/public/ig-suggested`);
      assert.equal(sugRes.status, 200);
      const sugData = (await sugRes.json()) as { accounts: unknown[] };
      assert.equal(sugData.accounts.length, 0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });

  it('returns public YouTube channel previews via YouTube Data API v3 and protects session suggestions', async () => {
    const config = makeTestConfig({ googleClientId: 'g_cid', googleClientSecret: 'g_sec' });
    const fakeFetch: typeof fetch = async (input) => {
      const url = decodeURIComponent(String(input));
      if (url.includes('forHandle=@pranavgaming26')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                snippet: {
                  title: 'Pranav Gaming',
                  customUrl: '@pranavgaming26',
                  thumbnails: { medium: { url: 'https://yt3.ggpht.com/avatar.jpg' } },
                },
                statistics: { subscriberCount: '1250', videoCount: '48' },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    };

    const { app, store, encryptionKey } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      await store.upsertYouTubeChannel({
        channelId: 'UChyuK72Gy0Sq_VfnlD8Fc_A',
        title: 'Pranav Gaming',
        handle: '@pranavgaming26',
        accessTokenEnc: encryptToken('yt_tok_1', encryptionKey),
        tokenExpiresAt: Date.now() + 3600_000,
      });

      const badRes = await fetch(`${baseUrl}/api/public/yt-lookup?handle=bad%20handle!`);
      assert.equal(badRes.status, 400);

      const okRes = await fetch(`${baseUrl}/api/public/yt-lookup?handle=pranavgaming26`);
      assert.equal(okRes.status, 200);
      const okData = (await okRes.json()) as {
        found: boolean;
        channel: { title: string; handle: string; thumbnailUrl: string; subscriberCount: number; videoCount: number };
      };
      assert.equal(okData.found, true);
      assert.equal(okData.channel.title, 'Pranav Gaming');
      assert.equal(okData.channel.handle, '@pranavgaming26');
      assert.equal(okData.channel.thumbnailUrl, 'https://yt3.ggpht.com/avatar.jpg');
      assert.equal(okData.channel.subscriberCount, 1250);
      assert.equal(okData.channel.videoCount, 48);

      const sugRes = await fetch(`${baseUrl}/api/public/yt-suggested`);
      assert.equal(sugRes.status, 200);
      const sugData = (await sugRes.json()) as { channels: unknown[] };
      assert.equal(sugData.channels.length, 0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });

  it('searches multiple YouTube channels by handle or name and deduplicates results', async () => {
    const config = makeTestConfig({ googleClientId: 'g_cid', googleClientSecret: 'g_sec' });
    const fakeFetch: typeof fetch = async (input) => {
      const url = decodeURIComponent(String(input));
      if (url.includes('forHandle=@pranavgaming')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                snippet: { title: 'Pranav Gaming', customUrl: '@pranavgaming', thumbnails: { medium: { url: 'https://yt/1.jpg' } } },
                statistics: { subscriberCount: '8100', videoCount: '199' },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/youtube/v3/search?')) {
        return new Response(
          JSON.stringify({
            items: [
              { id: { channelId: 'UC_BIG' } },
              { id: { channelId: 'UC_USER' } },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('id=UC_BIG,UC_USER')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                snippet: { title: 'Pranav Gaming', customUrl: '@pranavgaming', thumbnails: { medium: { url: 'https://yt/1.jpg' } } },
                statistics: { subscriberCount: '8100', videoCount: '199' },
              },
              {
                snippet: { title: 'Pranav Gaming', customUrl: '@pranavgaming26', thumbnails: { medium: { url: 'https://yt/2.jpg' } } },
                statistics: { subscriberCount: '62', videoCount: '17' },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    };

    const { app, store, encryptionKey } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      await store.upsertYouTubeChannel({
        channelId: 'UC_USER',
        title: 'Pranav Gaming',
        handle: '@pranavgaming26',
        accessTokenEnc: encryptToken('yt_tok_s', encryptionKey),
        tokenExpiresAt: Date.now() + 3600_000,
      });

      const badRes = await fetch(`${baseUrl}/api/public/yt-search?q=a`);
      assert.equal(badRes.status, 400);

      const res = await fetch(`${baseUrl}/api/public/yt-search?q=pranavgaming`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as {
        channels: Array<{ handle: string; subscriberCount: number }>;
      };
      assert.equal(data.channels.length, 2);
      assert.equal(data.channels[0].handle, '@pranavgaming');
      assert.equal(data.channels[1].handle, '@pranavgaming26');
      assert.equal(data.channels[1].subscriberCount, 62);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });

  it('deletes a single log entry and clears all logs for Instagram and YouTube', async () => {
    const config = makeTestConfig();
    const { app, store, encryptionKey } = createApp({ config });
    await store.init();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const { account } = await store.upsertAccount({
        igUserId: 'ig_log_del',
        username: 'logtester',
        authMode: 'unified',
        accessTokenEnc: encryptToken('tok', encryptionKey),
        tokenExpiresAt: 0,
      });
      const l1 = await store.addMessageLog({
        accountId: account.id,
        senderIgsid: 'u1',
        incomingText: 'first',
        status: 'skipped_no_match',
      });
      await store.addMessageLog({
        accountId: account.id,
        senderIgsid: 'u2',
        incomingText: 'second',
        status: 'skipped_no_match',
      });

      const delOne = await fetch(`${baseUrl}/api/accounts/${account.id}/logs/${l1.id}`, {
        method: 'DELETE',
        headers: { 'x-api-key': config.adminApiKey },
      });
      assert.equal(delOne.status, 200);
      assert.equal((await store.listMessageLogs(account.id, 10)).length, 1);

      const delAll = await fetch(`${baseUrl}/api/accounts/${account.id}/logs`, {
        method: 'DELETE',
        headers: { 'x-api-key': config.adminApiKey },
      });
      assert.equal(delAll.status, 200);
      assert.equal(((await delAll.json()) as { deletedCount: number }).deletedCount, 1);
      assert.equal((await store.listMessageLogs(account.id, 10)).length, 0);

      const { channel } = await store.upsertYouTubeChannel({
        channelId: 'UC_LOG_DEL',
        title: 'Log YT',
        handle: '@logyt',
        accessTokenEnc: encryptToken('yt', encryptionKey),
        tokenExpiresAt: Date.now() + 3600_000,
      });
      const y1 = await store.addYouTubeLog({
        channelId: channel.id,
        commentId: 'c1',
        authorName: '@a',
        incomingText: 'hi',
        status: 'replied',
      });
      await store.addYouTubeLog({
        channelId: channel.id,
        commentId: 'c2',
        authorName: '@b',
        incomingText: 'yo',
        status: 'replied',
      });

      const yDelOne = await fetch(`${baseUrl}/api/youtube/channels/${channel.id}/logs/${y1.id}`, {
        method: 'DELETE',
        headers: { 'x-api-key': config.adminApiKey },
      });
      assert.equal(yDelOne.status, 200);
      assert.equal((await store.listYouTubeLogs(channel.id, 10)).length, 1);

      const yDelAll = await fetch(`${baseUrl}/api/youtube/channels/${channel.id}/logs`, {
        method: 'DELETE',
        headers: { 'x-api-key': config.adminApiKey },
      });
      assert.equal(yDelAll.status, 200);
      assert.equal(((await yDelAll.json()) as { deletedCount: number }).deletedCount, 1);
      assert.equal((await store.listYouTubeLogs(channel.id, 10)).length, 0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });

  it('enforces auth, rate limits, multi-frame analyze, and swappable provider in Thumbnail pipeline', async () => {
    let sawRefCount = 0;
    let sawNoHudRule = false;
    let sawEdit = false;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      if (url.includes('gemini-2.5-flash:generateContent')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        analysis: {
                          game: 'Free Fire',
                          mainCharacter: 'Hero in red scarf and black mask',
                          mood: 'tense stealth suspense',
                          excitingMoment: 'Hiding behind Clock Tower pillar inches from seeker',
                        },
                        hooks: ['FOUND ME?!', '1 SECOND LEFT!', 'SO CLOSE!'],
                        concepts: [
                          { id: 'c1', label: 'Hiding Near Enemy', angle: 'Stealth tension', sceneSummary: 'Crouching behind cover', headline: 'FOUND ME?!', accentColor: '#ff6a00', textSide: 'left', artPrompt: 'Hero crouching behind pillar' },
                          { id: 'c2', label: 'Giant Clock', angle: 'Countdown dread', sceneSummary: 'Towering clock', headline: '1 SECOND LEFT!', accentColor: '#facc15', textSide: 'right', artPrompt: 'Giant glowing clock face no digits' },
                          { id: 'c3', label: 'High Chase', angle: 'Pursuit action', sceneSummary: 'Sprinting through smoke', headline: 'RUN NOW!', accentColor: '#ef4444', textSide: 'left', artPrompt: 'Hero sprinting in smoke' },
                          { id: 'c4', label: 'Shocked Face', angle: 'Reaction closeup', sceneSummary: 'Close-up panic', headline: 'SO CLOSE!', accentColor: '#22d3ee', textSide: 'left', artPrompt: 'Close-up panic lighting' },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('gemini-2.5-flash-image:generateContent')) {
        const parsed = JSON.parse(bodyText) as { contents: Array<{ parts: Array<{ inlineData?: unknown; text?: string }> }> };
        const parts = parsed.contents[0]?.parts ?? [];
        sawRefCount = parts.filter((p) => Boolean(p.inlineData)).length;
        const promptText = parts.map((p) => p.text || '').join('\n');
        sawNoHudRule = promptText.includes('COMPLETELY REMOVE ALL game UI') && promptText.includes('STRICTLY ZERO TEXT');
        sawEdit = promptText.includes('make it night');
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('not found', { status: 404 });
    };

    const config = makeTestConfig({
      geminiApiKey: 'test-gemini-secret',
      thumbnailDailyLimit: 2,
      thumbnailBurstLimit: 2,
    });
    const { app, store } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    try {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      const fakeFrame = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';

      // Status never leaks provider names or secrets
      const stRaw = await (await fetch(`${baseUrl}/api/thumbnails/status`)).text();
      assert.equal(stRaw.toLowerCase().includes('gemini'), false);
      assert.equal(stRaw.includes('test-gemini-secret'), false);
      const st = JSON.parse(stRaw) as { configured: boolean; limit: number };
      assert.equal(st.configured, true);
      assert.equal(st.limit, 2);

      // Auth required
      const unauth = await fetch(`${baseUrl}/api/thumbnails/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'test scene' }),
      });
      assert.equal(unauth.status, 401);

      // Analyze 3 frames + title
      const aRes = await fetch(`${baseUrl}/api/thumbnails/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.adminApiKey },
        body: JSON.stringify({
          title: 'Playing Hide and Seek in Clock Tower',
          format: '16:9',
          referenceFrames: [fakeFrame, fakeFrame, fakeFrame],
        }),
      });
      assert.equal(aRes.status, 200);
      const aData = (await aRes.json()) as {
        analysis: { game: string };
        hooks: string[];
        concepts: Array<{ artPrompt: string; textSide: string }>;
        mode: string;
      };
      assert.equal(aData.mode, 'ai');
      assert.equal(aData.analysis.game, 'Free Fire');
      assert.equal(aData.hooks.length, 3);
      assert.equal(aData.hooks[0], 'FOUND ME?!');
      assert.equal(aData.concepts.length, 4);

      // Generate Concept #1 with 3 reference frames + edit instruction
      const g1 = await fetch(`${baseUrl}/api/thumbnails/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.adminApiKey },
        body: JSON.stringify({
          prompt: aData.concepts[0].artPrompt,
          format: '16:9',
          textSide: aData.concepts[0].textSide,
          analysis: aData.analysis,
          editInstruction: 'make it night',
          referenceFrames: [fakeFrame, fakeFrame, fakeFrame],
        }),
      });
      assert.equal(g1.status, 200);
      const g1Data = (await g1.json()) as { imageDataUrl: string; remaining: number };
      assert.ok(g1Data.imageDataUrl.startsWith('data:image/png;base64,'));
      assert.equal(g1Data.remaining, 1);
      assert.equal(sawRefCount, 3);
      assert.equal(sawNoHudRule, true);
      assert.equal(sawEdit, true);

      // Consume 2nd allowed generation
      const g2 = await fetch(`${baseUrl}/api/thumbnails/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.adminApiKey },
        body: JSON.stringify({ prompt: 'second take', format: '16:9', referenceFrames: [fakeFrame] }),
      });
      assert.equal(g2.status, 200);

      // 3rd generation hits per-user rate limit (429)
      const g3 = await fetch(`${baseUrl}/api/thumbnails/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.adminApiKey },
        body: JSON.stringify({ prompt: 'third take', format: '16:9', referenceFrames: [fakeFrame] }),
      });
      assert.equal(g3.status, 429);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });

  it('supports MuAPI (Open-Generative-AI backend) submit-and-poll with zero frontend leaks', async () => {
    let submitted = false;
    let polled = false;
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://api.muapi.ai/api/v1/flux-dev') {
        submitted = true;
        return new Response(JSON.stringify({ request_id: 'req_123', status: 'processing' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.muapi.ai/api/v1/predictions/req_123/result') {
        polled = true;
        return new Response(
          JSON.stringify({ status: 'completed', outputs: ['https://cdn.muapi.ai/out/thumb.png'] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://cdn.muapi.ai/out/thumb.png') {
        return new Response(Buffer.alloc(400, 0x88), { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      return new Response('not found', { status: 404 });
    };

    const config = makeTestConfig({
      imageProvider: 'muapi',
      muapiApiKey: 'mu_secret_test',
      muapiImageModel: 'flux-dev',
    });
    const { app, store } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    try {
      const addr = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/thumbnails/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.adminApiKey },
        body: JSON.stringify({ prompt: 'gta neon night chase', format: '16:9' }),
      });
      assert.equal(res.status, 200);
      assert.equal(submitted, true);
      assert.equal(polled, true);
      const raw = await res.text();
      assert.equal(raw.toLowerCase().includes('muapi'), false);
      assert.equal(raw.includes('mu_secret_test'), false);
      const data = JSON.parse(raw) as { imageDataUrl: string };
      assert.ok(data.imageDataUrl.startsWith('data:image/png;base64,'));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });

  it('uses Cloudflare Workers AI flux-2-klein-4b multipart with 3/day cap and zero leaks', async () => {
    let sawAuth = false;
    let sawNoSteps = false;
    let sawRefCount = 0;
    let hitUrl = '';

    const fakeFetch: typeof fetch = async (input, init) => {
      hitUrl = typeof input === 'string' ? input : input.toString();
      const hdrs = new Headers(init?.headers);
      sawAuth = hdrs.get('authorization') === 'Bearer cf_secret_tok';
      if (init?.body instanceof FormData) {
        sawNoSteps = !init.body.has('steps');
        sawRefCount = ['input_image_0', 'input_image_1', 'input_image_2', 'input_image_3'].filter((k) =>
          init.body instanceof FormData && init.body.has(k)
        ).length;
      }
      const jpgBuf = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 0x22)]);
      return new Response(
        JSON.stringify({ success: true, result: { image: jpgBuf.toString('base64') }, errors: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const config = makeTestConfig({
      imageProvider: 'cloudflare',
      cloudflareAccountId: 'acct_12345',
      cloudflareApiToken: 'cf_secret_tok',
      cloudflareImageModel: '@cf/black-forest-labs/flux-2-klein-4b',
      thumbnailDailyLimit: 3,
      thumbnailBurstLimit: 3,
    });
    const { app, store } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    try {
      const addr = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${addr.port}`;
      const fakeFrame = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';

      for (let i = 0; i < 3; i++) {
        const res = await fetch(`${base}/api/thumbnails/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': config.adminApiKey },
          body: JSON.stringify({
            prompt: 'epic gta showdown',
            format: '16:9',
            referenceFrames: [fakeFrame, fakeFrame, fakeFrame],
          }),
        });
        assert.equal(res.status, 200);
        const raw = await res.text();
        assert.equal(raw.toLowerCase().includes('cloudflare'), false);
        assert.equal(raw.includes('cf_secret_tok'), false);
      }

      assert.ok(hitUrl.includes('/accounts/acct_12345/ai/run/@cf/black-forest-labs/flux-2-klein-4b'));
      assert.equal(sawAuth, true);
      assert.equal(sawNoSteps, true);
      assert.equal(sawRefCount, 3);

      // 4th request hits exact 3/day cap message
      const blocked = await fetch(`${base}/api/thumbnails/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.adminApiKey },
        body: JSON.stringify({ prompt: 'fourth try', format: '16:9' }),
      });
      assert.equal(blocked.status, 429);
      const bJson = (await blocked.json()) as { error: string };
      assert.equal(bJson.error, 'Daily limit reached, try again tomorrow.');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });

  it('returns "Generator offline" when self-hosted THUMBNAIL_API_URL is unreachable', async () => {
    const fakeFetch: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };
    const config = makeTestConfig({
      imageProvider: 'custom',
      customImageApiUrl: 'https://offline.example.invalid',
      customImageApiKey: 'local_secret',
    });
    const { app, store } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    try {
      const addr = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/thumbnails/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.adminApiKey },
        body: JSON.stringify({ prompt: 'test offline', format: '16:9' }),
      });
      assert.equal(res.status, 503);
      const data = (await res.json()) as { error: string };
      assert.equal(data.error, 'Generator offline');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });
});

function makeMinimalPng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(32);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8; // bit depth
  buf[25] = 2; // RGB
  return buf;
}

describe('YouTube pro features (1-6) & quota guard', () => {
  it('enforces thumbnail validation, moderation dry-run/batch/undo, optimizer snapshot/restore, first comment, growth alerts, and live chat bot guards', async () => {
    const modCalls: Array<{ url: string; method: string }> = [];
    const videoUpdates: Array<Record<string, unknown>> = [];
    const postedTopComments: string[] = [];
    const liveReplies: string[] = [];
    const liveDeletes: string[] = [];
    let thumbUploads = 0;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();

      if (url.includes('upload/youtube/v3/thumbnails/set')) {
        thumbUploads += 1;
        return new Response(JSON.stringify({ items: [{ default: { url: 'https://i.ytimg.com/vi/abc12345/default.jpg' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/youtube/v3/comments/setModerationStatus')) {
        modCalls.push({ url, method });
        return new Response(null, { status: 204 });
      }
      if (url.includes('/youtube/v3/videos?part=snippet') && method === 'PUT') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { id: string; snippet: Record<string, unknown> };
        videoUpdates.push(parsed);
        return new Response(JSON.stringify({ id: parsed.id, snippet: parsed.snippet }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/youtube/v3/videos?part=')) {
        const nowIso = new Date(Date.now() + 5000).toISOString();
        const oldIso = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
        return new Response(JSON.stringify({
          items: [
            {
              id: 'vid_new_1',
              snippet: { title: 'New Public Upload', description: 'Original desc', tags: ['gaming'], categoryId: '20', defaultLanguage: 'en', publishedAt: nowIso },
              status: { privacyStatus: 'public' },
              processingDetails: { processingStatus: 'succeeded' },
              statistics: { viewCount: '50', likeCount: '5', commentCount: '1' },
            },
            {
              id: 'vid_low_1',
              snippet: { title: 'Low Views Video', description: 'd', tags: ['gta'], categoryId: '20', publishedAt: oldIso },
              status: { privacyStatus: 'public' },
              statistics: { viewCount: '100', likeCount: '10', commentCount: '2' },
            },
            {
              id: 'vid_base_1',
              snippet: { title: 'Base 1', description: 'd', tags: [], categoryId: '20', publishedAt: oldIso },
              status: { privacyStatus: 'public' },
              statistics: { viewCount: '1000', likeCount: '100', commentCount: '20' },
            },
            {
              id: 'vid_base_2',
              snippet: { title: 'Base 2', description: 'd', tags: [], categoryId: '20', publishedAt: oldIso },
              status: { privacyStatus: 'public' },
              statistics: { viewCount: '1200', likeCount: '120', commentCount: '25' },
            },
            {
              id: 'vid_base_3',
              snippet: { title: 'Base 3', description: 'd', tags: [], categoryId: '20', publishedAt: oldIso },
              status: { privacyStatus: 'public' },
              statistics: { viewCount: '1100', likeCount: '110', commentCount: '22' },
            },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/channels?part=contentDetails')) {
        return new Response(JSON.stringify({ items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU_TEST' } } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/youtube/v3/playlistItems')) {
        const nowIso = new Date(Date.now() + 5000).toISOString();
        const oldIso = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
        return new Response(JSON.stringify({
          items: [
            { snippet: { title: 'New Public Upload', publishedAt: nowIso, resourceId: { videoId: 'vid_new_1' } } },
            { snippet: { title: 'Old Upload', publishedAt: oldIso, resourceId: { videoId: 'vid_low_1' } } },
            { snippet: { title: 'Base 1', publishedAt: oldIso, resourceId: { videoId: 'vid_base_1' } } },
            { snippet: { title: 'Base 2', publishedAt: oldIso, resourceId: { videoId: 'vid_base_2' } } },
            { snippet: { title: 'Base 3', publishedAt: oldIso, resourceId: { videoId: 'vid_base_3' } } },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/commentThreads') && method === 'GET') {
        return new Response(JSON.stringify({
          items: [
            { snippet: { videoId: 'vid_new_1', topLevelComment: { id: 'c_spam_1', snippet: { authorDisplayName: 'Bot1', authorChannelId: { value: 'UC_BOT1' }, textOriginal: 'free nitro at bit.ly/scam123', publishedAt: new Date().toISOString() } } } },
            { snippet: { videoId: 'vid_new_1', topLevelComment: { id: 'c_trusted', snippet: { authorDisplayName: 'TrustedPal', authorChannelId: { value: 'UC_TRUSTED' }, textOriginal: 'free nitro joke', publishedAt: new Date().toISOString() } } } },
            { snippet: { videoId: 'vid_new_1', topLevelComment: { id: 'c_owner', snippet: { authorDisplayName: 'MyChannel', authorChannelId: { value: 'UC_OWNER' }, textOriginal: 'bit.ly/ownlink', publishedAt: new Date().toISOString() } } } },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/commentThreads?part=snippet') && method === 'POST') {
        const b = JSON.parse(String(init?.body || '{}')) as { snippet?: { topLevelComment?: { snippet?: { textOriginal?: string } } } };
        postedTopComments.push(b.snippet?.topLevelComment?.snippet?.textOriginal || '');
        return new Response(JSON.stringify({ id: 'thread_1', snippet: { topLevelComment: { id: 'top_cmt_1' } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/youtube/v3/liveBroadcasts')) {
        return new Response(JSON.stringify({
          items: [{ id: 'bc_1', snippet: { title: 'GTA RP Live', liveChatId: 'chat_1' }, status: { lifeCycleStatus: 'live' } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/liveChat/messages') && method === 'GET') {
        const nowIso = new Date().toISOString();
        return new Response(JSON.stringify({
          nextPageToken: 'tok2',
          pollingIntervalMillis: 5000,
          items: [
            { id: 'lm_own', snippet: { publishedAt: nowIso, textMessageDetails: { messageText: '!discord' } }, authorDetails: { channelId: 'UC_OWNER', displayName: 'Owner' } },
            { id: 'lm_cmd', snippet: { publishedAt: nowIso, textMessageDetails: { messageText: '!discord' } }, authorDetails: { channelId: 'UC_V1', displayName: 'Viewer1' } },
            { id: 'lm_spam', snippet: { publishedAt: nowIso, textMessageDetails: { messageText: 'free nitro bit.ly/bad' } }, authorDetails: { channelId: 'UC_V2', displayName: 'Spammer' } },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/liveChat/messages') && method === 'POST') {
        const b = JSON.parse(String(init?.body || '{}')) as { snippet?: { textMessageDetails?: { messageText?: string } } };
        liveReplies.push(b.snippet?.textMessageDetails?.messageText || '');
        return new Response(JSON.stringify({ id: 'lm_reply_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/liveChat/messages?id=') && method === 'DELETE') {
        liveDeletes.push(url);
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const config = makeTestConfig({ googleClientId: 'gid', googleClientSecret: 'gsec' });
    const { app, store, encryptionKey } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const { channel } = await store.upsertYouTubeChannel({
      channelId: 'UC_OWNER',
      title: 'MyChannel',
      handle: '@mychannel',
      accessTokenEnc: encryptToken('yt-tok', encryptionKey),
      refreshTokenEnc: encryptToken('yt-ref', encryptionKey),
      tokenExpiresAt: Date.now() + 3600_000,
    });

    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${addr.port}/api/youtube/channels/${channel.id}`;
    const hdr = { 'x-api-key': config.adminApiKey, 'Content-Type': 'application/json' };

    try {
      // Feature #1: rejects wrong dims
      const badPng = makeMinimalPng(640, 360).toString('base64');
      const rBad = await fetch(`${base}/videos/vid_new_1/thumbnail`, {
        method: 'POST', headers: hdr, body: JSON.stringify({ imageDataUrl: `data:image/png;base64,${badPng}` }),
      });
      assert.equal(rBad.status, 400);

      // Feature #1: accepts 1280x720 PNG and rejects duplicate
      const goodPng = makeMinimalPng(1280, 720).toString('base64');
      const rGood = await fetch(`${base}/videos/vid_new_1/thumbnail`, {
        method: 'POST', headers: hdr, body: JSON.stringify({ imageDataUrl: `data:image/png;base64,${goodPng}` }),
      });
      assert.equal(rGood.status, 200);
      assert.equal(thumbUploads, 1);
      const rDup = await fetch(`${base}/videos/vid_new_1/thumbnail`, {
        method: 'POST', headers: hdr, body: JSON.stringify({ imageDataUrl: `data:image/png;base64,${goodPng}` }),
      });
      assert.equal(rDup.status, 409);

      // Feature #2: default OFF, dry-run skips write, live batches heldForReview & Undo works
      const modInit = await (await fetch(`${base}/moderation`, { headers: hdr })).json() as { enabled: boolean; config: { dryRun: boolean } };
      assert.equal(modInit.enabled, false);
      assert.equal(modInit.config.dryRun, true);
      await fetch(`${base}/moderation/settings`, {
        method: 'PUT', headers: hdr, body: JSON.stringify({ enabled: true, dryRun: false, trustedAuthors: ['UC_TRUSTED'], bannedWords: ['badword'] }),
      });
      const modRun = await (await fetch(`${base}/moderation/run`, { method: 'POST', headers: hdr })).json() as { result: { held: number }; actions: Array<{ id: string; commentId: string; actionStatus: string }> };
      assert.equal(modRun.result.held, 1);
      assert.equal(modCalls.length, 1);
      assert.ok(modCalls[0].url.includes('moderationStatus=heldForReview'));
      assert.equal(modCalls[0].url.includes('c_trusted'), false);
      assert.equal(modCalls[0].url.includes('c_owner'), false);
      const heldAction = modRun.actions[0];
      const undoRes = await fetch(`${base}/moderation/${heldAction.id}/undo`, { method: 'POST', headers: hdr });
      assert.equal(undoRes.status, 200);
      assert.ok(modCalls[1].url.includes('moderationStatus=published'));

      // Feature #3: optimize draft + save preserves categoryId/defaultLanguage + restore
      const optRes = await (await fetch(`${base}/videos/vid_new_1/optimize`, {
        method: 'POST', headers: hdr, body: JSON.stringify({ title: 'GTA RP Police Chase', description: '', tags: ['gta'] }),
      })).json() as { suggestions: { titles: string[] } };
      assert.equal(optRes.suggestions.titles.length, 5);
      const saveRes = await (await fetch(`${base}/videos/vid_new_1/metadata`, {
        method: 'PUT', headers: hdr, body: JSON.stringify({ title: 'New Optimized Title', description: 'New desc', tags: ['gta', 'rp'] }),
      })).json() as { snapshots: Array<{ id: string; title: string }> };
      assert.equal(saveRes.snapshots.length, 1);
      assert.equal(saveRes.snapshots[0].title, 'New Public Upload');
      assert.equal((videoUpdates[0].snippet as Record<string, unknown>).categoryId, '20');
      assert.equal((videoUpdates[0].snippet as Record<string, unknown>).defaultLanguage, 'en');
      const restoreRes = await fetch(`${base}/videos/vid_new_1/restore/${saveRes.snapshots[0].id}`, { method: 'POST', headers: hdr });
      assert.equal(restoreRes.status, 200);
      assert.equal((videoUpdates[1].snippet as Record<string, unknown>).title, 'New Public Upload');

      // Feature #4: Auto First Comment posts once only on new public upload
      await fetch(`${base}/first-comment/settings`, {
        method: 'PUT', headers: hdr, body: JSON.stringify({ enabled: true, templateText: 'Welcome to {{title}}!' }),
      });
      await fetch(`${base}/first-comment/run`, { method: 'POST', headers: hdr });
      await fetch(`${base}/first-comment/run`, { method: 'POST', headers: hdr });
      assert.equal(postedTopComments.length, 1);
      assert.equal(postedTopComments[0], 'Welcome to New Public Upload!');

      // Feature #5: Growth Alerts flags vid_low_1 below median & dismisses
      const growthRes = await (await fetch(`${base}/growth/snapshot`, { method: 'POST', headers: hdr })).json() as { result: { alertsCreated: number }; alerts: Array<{ id: string; videoId: string }> };
      assert.equal(growthRes.result.alertsCreated, 1);
      assert.equal(growthRes.alerts[0].videoId, 'vid_low_1');
      const disRes = await fetch(`${base}/growth/alerts/${growthRes.alerts[0].id}/dismiss`, { method: 'POST', headers: hdr });
      assert.equal(disRes.status, 200);

      // Feature #6: Live Chat Bot handles !discord, ignores own message, deletes spam via liveChatMessages.delete
      await fetch(`${base}/live-bot/settings`, {
        method: 'PUT', headers: hdr, body: JSON.stringify({ enabled: true, spamModEnabled: true, commands: { '!discord': 'discord.gg/flect', '!specs': 'RTX', '!ip': 'rp.ip', '!rank': 'Gold' } }),
      });
      const startRes = await fetch(`${base}/live-bot/sessions/start`, { method: 'POST', headers: hdr });
      assert.equal(startRes.status, 201);
      const tick1 = await (await fetch(`${base}/live-bot/tick`, { method: 'POST', headers: hdr })).json() as { result: { replied: number; skippedOwn: number; deletedSpam: number } };
      assert.equal(tick1.result.replied, 1);
      assert.equal(tick1.result.skippedOwn, 1);
      assert.equal(tick1.result.deletedSpam, 1);
      assert.equal(liveReplies[0], 'discord.gg/flect');
      assert.equal(liveDeletes.length, 1);
      // Duplicate tick does not repeat reply/delete
      const tick2 = await (await fetch(`${base}/live-bot/tick`, { method: 'POST', headers: hdr })).json() as { result: { replied: number; deletedSpam: number } };
      assert.equal(tick2.result.replied, 0);
      assert.equal(tick2.result.deletedSpam, 0);

      // Quota summary tracked everything accurately
      const quotaRes = await (await fetch(`${base}/quota`, { headers: hdr })).json() as { quota: { globalUsed: number; dailyLimit: number } };
      assert.ok(quotaRes.quota.globalUsed > 200);
      assert.equal(quotaRes.quota.dailyLimit, 10_000);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });
});

describe('YouTube Live Studio (Streamlabs-style stats, events, control & OBS overlays)', () => {
  it('returns stats/events, updates & transitions broadcasts, guards self-ban, and signs OBS overlays', async () => {
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();

      if (url.includes('/youtube/v3/channels?part=snippet%2Cstatistics')) {
        return new Response(JSON.stringify({
          items: [{
            id: 'UC_LIVE',
            snippet: { title: 'Pranav Live', customUrl: '@pranavlive' },
            statistics: { subscriberCount: '2500', hiddenSubscriberCount: false, viewCount: '150000', videoCount: '42' },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/liveBroadcasts/transition')) {
        return new Response(JSON.stringify({ id: 'bc_live', status: { lifeCycleStatus: 'complete' } }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/youtube/v3/liveBroadcasts?part=snippet') && method === 'PUT') {
        const b = JSON.parse(String(init?.body || '{}')) as { id: string; snippet: { title: string; description: string } };
        return new Response(JSON.stringify({ id: b.id, snippet: b.snippet }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/youtube/v3/liveBroadcasts?part=snippet') && method === 'GET') {
        return new Response(JSON.stringify({
          items: [{
            id: 'bc_live',
            snippet: { title: 'GTA RP Night', description: 'Live RP', liveChatId: 'chat_live', actualStartTime: new Date().toISOString() },
            status: { lifeCycleStatus: 'live' },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/playlistItems')) {
        return new Response(JSON.stringify({
          items: [{ snippet: { title: 'Past Stream', publishedAt: new Date().toISOString(), resourceId: { videoId: 'bc_past' } } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/videos?part=')) {
        return new Response(JSON.stringify({
          items: [
            {
              id: 'bc_live',
              snippet: { title: 'GTA RP Night', description: '', categoryId: '20', publishedAt: new Date().toISOString() },
              statistics: { viewCount: '520', likeCount: '45', commentCount: '12' },
              contentDetails: { duration: 'PT1H15M' },
              liveStreamingDetails: { concurrentViewers: '77', actualStartTime: new Date().toISOString() },
            },
            {
              id: 'bc_past',
              snippet: { title: 'Past Stream', description: '', categoryId: '20', publishedAt: new Date().toISOString() },
              statistics: { viewCount: '1200', likeCount: '95', commentCount: '34' },
              contentDetails: { duration: 'PT2H05M' },
            },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/superChatEvents')) {
        return new Response(JSON.stringify({
          items: [{
            id: 'sc_1',
            snippet: {
              createdAt: new Date().toISOString(),
              amountMicros: '100000000',
              currency: 'INR',
              displayString: '₹100.00',
              commentText: 'OP stream!',
              messageType: 1,
              supporterDetails: { displayName: 'SuperFan' },
            },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/commentThreads')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/liveChat/messages') && method === 'GET') {
        return new Response(JSON.stringify({
          pollingIntervalMillis: 5000,
          items: [{ id: 'lm1', snippet: { publishedAt: new Date().toISOString(), displayMessage: 'hi!' }, authorDetails: { channelId: 'UC_V', displayName: 'Viewer' } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/youtube/v3/liveChat/bans')) {
        return new Response(JSON.stringify({ id: 'ban_1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const config = makeTestConfig({ googleClientId: 'gid', googleClientSecret: 'gsec' });
    const { app, store, encryptionKey } = createApp({ config, fetchImpl: fakeFetch });
    await store.init();
    const { channel } = await store.upsertYouTubeChannel({
      channelId: 'UC_LIVE',
      title: 'Pranav Live',
      handle: '@pranavlive',
      accessTokenEnc: encryptToken('yt-tok', encryptionKey),
      refreshTokenEnc: encryptToken('yt-ref', encryptionKey),
      tokenExpiresAt: Date.now() + 3600_000,
    });
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address() as AddressInfo;
    const root = `http://127.0.0.1:${addr.port}`;
    const base = `${root}/api/youtube/channels/${channel.id}/live-studio`;
    const hdr = { 'x-api-key': config.adminApiKey, 'Content-Type': 'application/json' };

    try {
      const stats = await (await fetch(`${base}/stats`, { headers: hdr })).json() as {
        channelStats: { subscriberCount: number };
        liveDetails: { concurrentViewers: number };
        pastStreams: Array<{ id: string }>;
      };
      assert.equal(stats.channelStats.subscriberCount, 2500);
      assert.equal(stats.liveDetails.concurrentViewers, 77);
      assert.equal(stats.pastStreams.length, 1);

      const ev = await (await fetch(`${base}/events`, { headers: hdr })).json() as {
        superChats: Array<{ displayString: string }>;
        chatMessages: Array<{ id: string }>;
      };
      assert.equal(ev.superChats[0].displayString, '₹100.00');
      assert.equal(ev.chatMessages.length, 1);

      const upd = await (await fetch(`${base}/broadcast/bc_live`, {
        method: 'PUT', headers: hdr, body: JSON.stringify({ title: 'New Live Title', description: 'Updated' }),
      })).json() as { updated: { title: string } };
      assert.equal(upd.updated.title, 'New Live Title');

      const tr = await (await fetch(`${base}/broadcast/bc_live/transition`, {
        method: 'POST', headers: hdr, body: JSON.stringify({ status: 'complete' }),
      })).json() as { transitioned: { lifeCycleStatus: string } };
      assert.equal(tr.transitioned.lifeCycleStatus, 'complete');

      // Blocks self-ban, allows viewer timeout
      const selfBan = await fetch(`${base}/chat/ban`, {
        method: 'POST', headers: hdr, body: JSON.stringify({ liveChatId: 'chat_live', authorChannelId: 'UC_LIVE' }),
      });
      assert.equal(selfBan.status, 400);
      const okBan = await fetch(`${base}/chat/ban`, {
        method: 'POST', headers: hdr, body: JSON.stringify({ liveChatId: 'chat_live', authorChannelId: 'UC_V' }),
      });
      assert.equal(okBan.status, 200);

      // Signed OBS overlay URL rejects tampered sig & serves valid sig without cookie
      const ov = await (await fetch(`${base}/overlays?goal=5000`, { headers: hdr })).json() as { urls: { subgoal: string; viewers: string } };
      const u = new URL(ov.urls.subgoal);
      const badRes = await fetch(`${root}/api/public/yt-overlay?channel=${channel.id}&widget=subgoal&goal=5000&sig=bad`);
      assert.equal(badRes.status, 403);
      const okRes = await fetch(`${root}/api/public/yt-overlay${u.search}`);
      assert.equal(okRes.status, 200);
      const okJson = await okRes.json() as { subscriberCount: number; goal: number };
      assert.equal(okJson.subscriberCount, 2500);
      assert.equal(okJson.goal, 5000);

      // Alert Box config, Test Alert trigger, 15 Widgets & 6 Original Themes
      const cfg = await (await fetch(`${base}/config`, { headers: hdr })).json() as {
        themes: Array<{ id: string }>;
        catalog: Array<{ id: string }>;
        overlayUrls: Record<string, string>;
      };
      assert.equal(cfg.themes.length, 6);
      assert.equal(cfg.catalog.length, 15);
      assert.ok(cfg.overlayUrls.alertbox);
      assert.ok(cfg.overlayUrls.wheel);

      const testAlert = await (await fetch(`${base}/alert-box/test`, {
        method: 'POST', headers: hdr, body: JSON.stringify({ eventKey: 'superchats', name: 'Hero', amount: '₹500' }),
      })).json() as { triggered: boolean; testEvent: { eventKey: string } };
      assert.equal(testAlert.triggered, true);
      assert.equal(testAlert.testEvent.eventKey, 'superchats');

      const abOverlayUrl = new URL(cfg.overlayUrls.alertbox);
      const abPub = await (await fetch(`${root}/api/public/yt-overlay${abOverlayUrl.search}`)).json() as {
        alertBox: { lastTestEvent: { name: string; amount: string } };
      };
      assert.equal(abPub.alertBox.lastTestEvent.name, 'Hero');
      assert.equal(abPub.alertBox.lastTestEvent.amount, '₹500');

      const themeRes = await (await fetch(`${base}/theme`, {
        method: 'POST', headers: hdr, body: JSON.stringify({ themeId: 'neon-cyber' }),
      })).json() as { applied: boolean; theme: { id: string } };
      assert.equal(themeRes.applied, true);
      assert.equal(themeRes.theme.id, 'neon-cyber');

      const bossSave = await (await fetch(`${base}/widgets/boss`, {
        method: 'PUT', headers: hdr, body: JSON.stringify({ bossName: 'Robo Rex', currentHp: 500, maxHp: 1000 }),
      })).json() as { config: { bossName: string; currentHp: number } };
      assert.equal(bossSave.config.bossName, 'Robo Rex');
      assert.equal(bossSave.config.currentHp, 500);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    }
  });
});
