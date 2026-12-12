import { serve } from '@hono/node-server';
import { aiFromEnv, consoleLogger, createCore, loadRegistry, resendMailer, type VideoRenderer } from '@orbitry/core';
import { createDb } from '@orbitry/db';
import { startScheduler } from '@orbitry/worker';
import { createApp } from './app';
import { loadEnv } from './env';

const env = loadEnv();
const handle = createDb({ url: env.databaseUrl, ...(env.dataDir ? { dataDir: env.dataDir } : {}) });
await handle.migrate();

/** Video rendering is opt-in: Remotion has its own license (see README). */
async function loadVideoRenderer() {
  if (env.video !== 'remotion') return null;
  const mod = (await import('@orbitry/video' as string)) as { createRemotionRenderer: () => VideoRenderer };
  console.log('[orbitry] video rendering enabled (Remotion)');
  return mod.createRemotionRenderer();
}

const core = createCore({
  videoRenderer: await loadVideoRenderer(),
  db: handle.db,
  secretKey: env.secretKey,
  publicUrl: env.publicUrl,
  allowSignup: env.allowSignup,
  demoLogin: env.demoLogin,
  allowPrivateHosts: env.allowPrivateHosts,
  registry: await loadRegistry(env.connectors),
  ai: aiFromEnv(),
  appUrl: env.appUrl,
  cloud: env.cloud,
  google: env.google,
  billing: env.billing,
  mailer: env.resend ? resendMailer({ ...env.resend, logger: consoleLogger }) : undefined,
});
if (env.cloud) console.log(`[orbitry] hosted mode: sign-up ${env.allowSignup ? 'open' : 'closed'}, billing ${env.billing ? 'on' : 'off'}, email ${env.resend ? 'on' : 'log only'}`);
if (core.ctx.ai) console.log(`[orbitry] AI assistant on (${core.ctx.ai.model})`);

const app = createApp(core, { secureCookies: env.publicUrl.startsWith('https://') });
const server = serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`[orbitry] API on http://localhost:${info.port} (db: ${handle.kind})`);
  console.log(`[orbitry] MCP endpoint: ${env.publicUrl}/mcp`);
});

const interrupted = await core.videos.failInterrupted();
if (interrupted) console.warn(`[orbitry] marked ${interrupted} interrupted video renders as failed`);

const scheduler = env.embeddedWorker ? startScheduler(core, { intervalMinutes: env.syncIntervalMinutes }) : null;

async function shutdown() {
  scheduler?.stop();
  server.close();
  await handle.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
