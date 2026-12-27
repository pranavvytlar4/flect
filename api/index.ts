import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';

const config = loadConfig();
const context = createApp({ config });

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await context.store.init();
  context.app(req as unknown as Parameters<typeof context.app>[0], res as unknown as Parameters<typeof context.app>[1]);
}
