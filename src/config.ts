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
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUri: string;
  customImageApiUrl?: string;
  customImageApiKey?: string;
  imageProvider?: string;
  geminiApiKey?: string;
  geminiImageModel?: string;
  geminiTextModel?: string;
  openaiApiKey?: string;
  openaiImageModel?: string;
  openaiTextModel?: string;
  hfToken?: string;
  hfImageModel?: string;
  cloudflareAccountId?: string;
  cloudflareApiToken?: string;
  cloudflareImageModel?: string;
  thumbnailApiUrl?: string;
  thumbnailApiKey?: string;
  muapiApiKey?: string;
  muapiImageModel?: string;
  thumbnailDailyLimit?: number;
  thumbnailBurstLimit?: number;
  databaseUrl: string;
  databasePath: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (env === process.env) {
    dotenv.config();
  }

  const port = Number.parseInt(env.PORT || '3000', 10);
  const resolvedPort = Number.isFinite(port) && port > 0 ? port : 3000;
  const vercelUrl = env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL || '';
  const fallbackBaseUrl = vercelUrl ? `https://${vercelUrl}` : `http://localhost:${resolvedPort}`;
  const publicBaseUrl = (env.PUBLIC_BASE_URL || fallbackBaseUrl).replace(/\/+$/, '');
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
    googleClientId: env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || '',
    googleRedirectUri:
      env.GOOGLE_REDIRECT_URI || `${publicBaseUrl}/auth/youtube/callback`,
    customImageApiUrl: (env.CUSTOM_IMAGE_API_URL || '').replace(/\/+$/, ''),
    customImageApiKey: env.CUSTOM_IMAGE_API_KEY || '',
    imageProvider: (env.IMAGE_PROVIDER || 'auto').trim().toLowerCase(),
    geminiApiKey: (env.GEMINI_API_KEY || '').trim(),
    geminiImageModel: (env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image').trim(),
    geminiTextModel: (env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash').trim(),
    openaiApiKey: (env.OPENAI_API_KEY || '').trim(),
    openaiImageModel: (env.OPENAI_IMAGE_MODEL || 'gpt-image-1').trim(),
    openaiTextModel: (env.OPENAI_TEXT_MODEL || 'gpt-4o-mini').trim(),
    hfToken: (env.HF_TOKEN || '').trim(),
    hfImageModel: (env.HF_IMAGE_MODEL || 'black-forest-labs/FLUX.1-schnell').trim(),
    cloudflareAccountId: (env.CLOUDFLARE_ACCOUNT_ID || '').trim(),
    cloudflareApiToken: (env.CLOUDFLARE_API_TOKEN || '').trim(),
    cloudflareImageModel: (env.CLOUDFLARE_IMAGE_MODEL || '@cf/black-forest-labs/flux-2-klein-4b').trim(),
    thumbnailApiUrl: (env.THUMBNAIL_API_URL || env.CUSTOM_IMAGE_API_URL || '').replace(/\/+$/, ''),
    thumbnailApiKey: (env.THUMBNAIL_API_KEY || env.CUSTOM_IMAGE_API_KEY || '').trim(),
    muapiApiKey: (env.MUAPI_API_KEY || '').trim(),
    muapiImageModel: (env.MUAPI_IMAGE_MODEL || 'flux-dev').trim(),
    thumbnailDailyLimit: Math.max(1, Number.parseInt(env.THUMBNAIL_DAILY_LIMIT || '3', 10) || 3),
    thumbnailBurstLimit: Math.max(1, Number.parseInt(env.THUMBNAIL_BURST_LIMIT || '3', 10) || 3),
    databaseUrl: env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRES_URL_NON_POOLING || '',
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

export function assertYouTubeOAuthConfigured(config: AppConfig): void {
  const missing: string[] = [];
  if (!config.googleClientId) missing.push('GOOGLE_CLIENT_ID');
  if (!config.googleClientSecret) missing.push('GOOGLE_CLIENT_SECRET');
  if (!config.googleRedirectUri) missing.push('GOOGLE_REDIRECT_URI');
  if (missing.length > 0) {
    throw new Error(`Missing required Google/YouTube OAuth config: ${missing.join(', ')}`);
  }
}
