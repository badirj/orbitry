import { serve } from '@hono/node-server';
import { createCore } from '@orbitry/core';
import { createDb } from '@orbitry/db';
import { startScheduler } from '@orbitry/worker';
import { createApp } from './app';
import { loadEnv } from './env';

const env = loadEnv();
const handle = createDb({ url: env.databaseUrl });
await handle.migrate();

const core = createCore({
  db: handle.db,
  secretKey: env.secretKey,
  publicUrl: env.publicUrl,
  allowSignup: env.allowSignup,
});

const app = createApp(core, { secureCookies: env.publicUrl.startsWith('https://') });
const server = serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`[orbitry] API on http://localhost:${info.port} (db: ${handle.kind})`);
  console.log(`[orbitry] MCP endpoint: ${env.publicUrl}/mcp`);
});

const scheduler = env.embeddedWorker ? startScheduler(core, { intervalMinutes: env.syncIntervalMinutes }) : null;

async function shutdown() {
  scheduler?.stop();
  server.close();
  await handle.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
