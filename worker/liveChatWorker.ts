/**
 * FLECT YouTube Live Chat Bot — Standalone Persistent Worker
 *
 * Vercel Functions cannot stay open for a multi-hour stream. Run this worker on:
 *   - Your PC while streaming ($0/mo): .\worker\start-local.ps1
 *   - Oracle Cloud Always Free ARM VM ($0/mo)
 *   - Fly.io (~$2.20/mo), Railway ($5/mo min), or Render ($7/mo)
 *
 * Connects to the same DATABASE_URL / TOKEN_ENCRYPTION_KEY / GOOGLE_CLIENT_* env vars.
 * Respects pollingIntervalMillis, daily YouTube quota reserve, cooldowns & loop protection.
 */

import dotenv from 'dotenv';
import { loadConfig } from '../src/config';
import { parseEncryptionKey } from '../src/crypto';
import { createStore } from '../src/db';
import { YouTubeApiClient } from '../src/services/youtubeApi';
import { runLiveChatBotTick } from '../src/services/youtubeAutomations';
import { LiveChatCooldownTracker } from '../src/services/youtubeLiveBot';
import { getValidYouTubeToken } from '../src/services/youtubePoller';

dotenv.config();

const SLEEP_IDLE_MS = 15_000;
let stopping = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.googleClientId || !config.googleClientSecret) {
    console.error('[live-worker] Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.');
    process.exit(1);
  }
  const encryptionKey = parseEncryptionKey(config.tokenEncryptionKey);
  const store = createStore(config);
  await store.init();
  const ytApi = new YouTubeApiClient({
    clientId: config.googleClientId,
    clientSecret: config.googleClientSecret,
    redirectUri: config.googleRedirectUri,
  });

  const cooldownMap = new Map<string, LiveChatCooldownTracker>();
  const nextPollAt = new Map<string, number>();

  const shutdown = () => {
    console.log('[live-worker] Shutting down gracefully...');
    stopping = true;
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  console.log('[live-worker] Started. Watching active YouTube live chat sessions...');

  while (!stopping) {
    try {
      const running = await store.listYouTubeLiveBotSessions(undefined, 'running');
      if (running.length === 0) {
        await sleep(SLEEP_IDLE_MS);
        continue;
      }

      let shortestWait = SLEEP_IDLE_MS;
      const now = Date.now();

      for (const session of running) {
        if (stopping) break;
        const due = nextPollAt.get(session.id) ?? 0;
        if (now < due) {
          shortestWait = Math.min(shortestWait, Math.max(1000, due - now));
          continue;
        }

        const ch = await store.getYouTubeChannelById(session.channelId);
        if (!ch) {
          await store.updateYouTubeLiveBotSession(session.id, {
            status: 'stopped',
            stoppedAt: now,
            lastError: 'Channel disconnected.',
          });
          continue;
        }

        let tracker = cooldownMap.get(ch.id);
        if (!tracker) {
          tracker = new LiveChatCooldownTracker();
          cooldownMap.set(ch.id, tracker);
        }

        try {
          const accessToken = await getValidYouTubeToken({
            channel: ch,
            store,
            ytApi,
            encryptionKey,
            now,
          });
          const tick = await runLiveChatBotTick({
            channel: ch,
            session,
            store,
            ytApi,
            accessToken,
            cooldowns: tracker,
            isBackground: true,
            nowMs: now,
          });
          if (tick.quotaStopped) {
            console.warn(`[live-worker] Daily quota buffer hit for ${ch.title}. Backing off 15 min.`);
            nextPollAt.set(session.id, Date.now() + 15 * 60 * 1000);
          } else {
            if (tick.replied > 0 || tick.deletedSpam > 0) {
              console.log(
                `[live-worker] ${ch.title}: polled=${tick.polled} replied=${tick.replied} spamDeleted=${tick.deletedSpam}`
              );
            }
            nextPollAt.set(session.id, Date.now() + tick.pollingIntervalMillis);
            shortestWait = Math.min(shortestWait, tick.pollingIntervalMillis);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`[live-worker] Error on session ${session.id}:`, msg);
          await store.updateYouTubeLiveBotSession(session.id, { lastError: msg.slice(0, 300) });
          nextPollAt.set(session.id, Date.now() + 30_000);
        }
      }

      await sleep(Math.max(1000, Math.min(shortestWait, SLEEP_IDLE_MS)));
    } catch (err) {
      console.error('[live-worker] Loop error:', err instanceof Error ? err.message : err);
      await sleep(SLEEP_IDLE_MS);
    }
  }

  await store.close();
  console.log('[live-worker] Stopped cleanly.');
}

void main();
