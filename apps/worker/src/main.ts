import { createCore, loadRegistry } from '@orbitry/core';
import { createDb } from '@orbitry/db';
import { startScheduler } from './scheduler';

const url = process.env.DATABASE_URL;
const secretKey = process.env.ORBITRY_SECRET_KEY;
if (!url || !secretKey) {
  console.error('The standalone worker needs DATABASE_URL (Postgres) and ORBITRY_SECRET_KEY.');
  console.error('For a single-process setup, run the API with ORBITRY_EMBEDDED_WORKER=true instead.');
  process.exit(1);
}

const handle = createDb({ url });
await handle.migrate();
const core = createCore({
  db: handle.db,
  secretKey,
  allowPrivateHosts: process.env.ORBITRY_ALLOW_PRIVATE_HOSTS === 'true',
  registry: await loadRegistry((process.env.ORBITRY_CONNECTORS ?? '').split(',')),
});
const scheduler = startScheduler(core, { intervalMinutes: Number(process.env.SYNC_INTERVAL_MINUTES ?? 60) });
console.log('[orbitry] worker started');

const stop = async () => {
  scheduler.stop();
  await handle.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
