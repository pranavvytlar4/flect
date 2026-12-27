import { decryptToken, encryptToken } from '../crypto';
import type { AutomationStore } from '../db';
import type { AccountRecord } from '../types';
import type { InstagramApiClient } from './instagramApi';

const DEFAULT_REFRESH_WINDOW_MS = 10 * 24 * 60 * 60 * 1000;

export async function getValidAccountToken(options: {
  account: AccountRecord;
  store: AutomationStore;
  igApi: InstagramApiClient;
  encryptionKey: Buffer | null;
  refreshWindowMs?: number;
  now?: number;
}): Promise<{ accessToken: string; refreshed: boolean }> {
  const {
    account,
    store,
    igApi,
    encryptionKey,
    refreshWindowMs = DEFAULT_REFRESH_WINDOW_MS,
    now = Date.now(),
  } = options;

  const currentToken = decryptToken(account.accessTokenEnc, encryptionKey);
  if (account.tokenExpiresAt === 0 || account.authMode === 'unified') {
    return { accessToken: currentToken, refreshed: false };
  }
  if (account.tokenExpiresAt <= now) {
    throw new Error(`Instagram access token for @${account.username} has expired. User must reconnect via OAuth.`);
  }

  if (account.tokenExpiresAt - now > refreshWindowMs) {
    return { accessToken: currentToken, refreshed: false };
  }

  try {
    const refreshed = await igApi.refreshLongLivedToken(currentToken);
    const nextExpiresAt = now + refreshed.expiresInSeconds * 1000;
    const encrypted = encryptToken(refreshed.accessToken, encryptionKey);
    await store.updateAccountToken(account.id, encrypted, nextExpiresAt);
    return { accessToken: refreshed.accessToken, refreshed: true };
  } catch (err) {
    console.warn(
      `[tokenRefresher] Failed to proactively refresh token for @${account.username}:`,
      err instanceof Error ? err.message : err
    );
    return { accessToken: currentToken, refreshed: false };
  }
}

export async function refreshExpiringAccounts(options: {
  store: AutomationStore;
  igApi: InstagramApiClient;
  encryptionKey: Buffer | null;
  withinMs?: number;
}): Promise<{ checked: number; refreshed: number; failed: number }> {
  const withinMs = options.withinMs ?? DEFAULT_REFRESH_WINDOW_MS;
  const expiring = await options.store.listExpiringAccounts(withinMs);
  let refreshed = 0;
  let failed = 0;

  for (const account of expiring) {
    try {
      const currentToken = decryptToken(account.accessTokenEnc, options.encryptionKey);
      const next = await options.igApi.refreshLongLivedToken(currentToken);
      const encrypted = encryptToken(next.accessToken, options.encryptionKey);
      await options.store.updateAccountToken(
        account.id,
        encrypted,
        Date.now() + next.expiresInSeconds * 1000
      );
      refreshed += 1;
    } catch (err) {
      failed += 1;
      console.warn(
        `[tokenRefresher] Scheduled refresh failed for @${account.username}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return { checked: expiring.length, refreshed, failed };
}
