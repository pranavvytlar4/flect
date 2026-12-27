import { createApp } from './app';
import { loadConfig } from './config';
import { refreshExpiringAccounts } from './services/tokenRefresher';

async function main(): Promise<void> {
  const config = loadConfig();
  const { app, store, igApi, encryptionKey } = createApp({ config });
  await store.init();

  if (!encryptionKey) {
    console.warn(
      '[security] TOKEN_ENCRYPTION_KEY is not set; Instagram tokens will be stored unencrypted. Set a 64-char hex key before deploying.'
    );
  }
  if (!config.adminApiKey) {
    console.warn(
      '[security] ADMIN_API_KEY is not set; /api/* admin API key auth is disabled until configured.'
    );
  }

  const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  // Periodically refresh expiring long-lived tokens and clean up old webhook dedup keys.
  const maintenanceTimer = setInterval(() => {
    void refreshExpiringAccounts({ store, igApi, encryptionKey }).catch((err) => {
      console.error('[maintenance] Token refresh sweep error:', err);
    });
    void store.pruneOldProcessedEvents(7 * ONE_DAY_MS).catch((err) => {
      console.error('[maintenance] Event prune error:', err);
    });
  }, TWELVE_HOURS_MS);
  maintenanceTimer.unref();

  const server = app.listen(config.port, () => {
    console.log(`Instagram DM Automation server listening on http://localhost:${config.port}`);
    console.log(`- Dashboard:      ${config.publicBaseUrl}/`);
    console.log(`- OAuth Connect:  ${config.publicBaseUrl}/auth/instagram/connect`);
    console.log(`- OAuth Callback: ${config.instagramRedirectUri}`);
    console.log(`- Webhook URL:    ${config.publicBaseUrl}/webhook/instagram`);
    console.log(`- Database:       ${config.databaseUrl ? 'Postgres (DATABASE_URL)' : `SQLite (${config.databasePath})`}`);
  });

  function shutdown(signal: string): void {
    console.log(`\nReceived ${signal}, shutting down...`);
    clearInterval(maintenanceTimer);
    server.close(() => {
      void store.close().finally(() => process.exit(0));
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
