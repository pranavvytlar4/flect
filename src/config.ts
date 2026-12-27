import dotenv from 'dotenv';
import type { AuthMode } from './types';

export interface AppConfig {
  port: number;
  publicBaseUrl: string;
  authMode: AuthMode;
  instagramAppId: string;
  instagramAppSecret: string;
  metaConfigId: string;
  instagramRedirectUri: string;
  graphApiVersion: string;
  webhookVerifyToken: string;
  adminApiKey: string;
  tokenEncryptionKey: string;
  oauthStateSecret: string;
  databasePath: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (env === process.env) {
    dotenv.config();
  }

  const port = Number.parseInt(env.PORT || '3000', 10);
  const resolvedPort = Number.isFinite(port) && port > 0 ? port : 3000;
  const publicBaseUrl = (env.PUBLIC_BASE_URL || `http://localhost:${resolvedPort}`).replace(/\/+$/, '');
  const instagramAppSecret = env.INSTAGRAM_APP_SECRET || '';
  const adminApiKey = env.ADMIN_API_KEY || '';
  const metaConfigId = env.META_CONFIG_ID || '';
  const explicitMode = env.INSTAGRAM_AUTH_MODE;
  const authMode: AuthMode =
    explicitMode === 'unified' || explicitMode === 'instagram_login'
      ? explicitMode
      : metaConfigId
        ? 'unified'
        : 'instagram_login';

  return {
    port: resolvedPort,
    publicBaseUrl,
    authMode,
    instagramAppId: env.INSTAGRAM_APP_ID || '',
    instagramAppSecret,
    metaConfigId,
    instagramRedirectUri:
      env.INSTAGRAM_REDIRECT_URI || `${publicBaseUrl}/auth/instagram/callback`,
    graphApiVersion: env.GRAPH_API_VERSION || 'v22.0',
    webhookVerifyToken: env.WEBHOOK_VERIFY_TOKEN || '',
    adminApiKey,
    tokenEncryptionKey: env.TOKEN_ENCRYPTION_KEY || '',
    oauthStateSecret:
      env.OAUTH_STATE_SECRET || instagramAppSecret || adminApiKey || 'dev-insecure-oauth-state-secret',
    databasePath: env.DATABASE_PATH || './data/ig-automation.db',
  };
}

export function assertInstagramOAuthConfigured(config: AppConfig): void {
  const missing: string[] = [];
  if (!config.instagramAppId) missing.push('INSTAGRAM_APP_ID');
  if (!config.instagramAppSecret) missing.push('INSTAGRAM_APP_SECRET');
  if (!config.instagramRedirectUri) missing.push('INSTAGRAM_REDIRECT_URI');
  if (config.authMode === 'unified' && !config.metaConfigId) {
    missing.push('META_CONFIG_ID');
  }
  if (missing.length > 0) {
    throw new Error(`Missing required Meta/Instagram OAuth config: ${missing.join(', ')}`);
  }
}
