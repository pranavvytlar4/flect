import { handleSchedule } from '@vercel/schedules';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { pollAllYouTubeChannels } from '../src/services/youtubePoller';

const config = loadConfig();
const context = createApp({ config });

export const POST = handleSchedule(async (metadata) => {
  if (!config.googleClientId || !config.googleClientSecret) {
    console.log(`[youtube-poll] Skipped (${metadata.executionId}): Google OAuth not configured.`);
    return;
  }
  await context.store.init();
  const results = await pollAllYouTubeChannels({
    store: context.store,
    ytApi: context.ytApi,
    encryptionKey: context.encryptionKey,
  });
  console.log(`[youtube-poll] Run ${metadata.executionId} checked ${results.length} channel(s):`, JSON.stringify(results));
});
