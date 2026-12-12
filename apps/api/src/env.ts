import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const bool = (v: string | undefined, fallback: boolean) =>
  v === undefined || v === '' ? fallback : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());

/**
 * Without ORBITRY_SECRET_KEY we generate one into .data/secret.key so a fresh `npm run dev`
 * just works. Production deployments should always set the variable.
 */
function secretKey(): string {
  if (process.env.ORBITRY_SECRET_KEY) return process.env.ORBITRY_SECRET_KEY;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('ORBITRY_SECRET_KEY is required in production');
  }
  const file = resolve(process.cwd(), '.data/secret.key');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  mkdirSync(resolve(process.cwd(), '.data'), { recursive: true });
  const key = randomBytes(32).toString('hex');
  writeFileSync(file, key, { mode: 0o600 });
  console.warn(`[orbitry] ORBITRY_SECRET_KEY not set; generated a dev key in ${file}`);
  return key;
}

export function loadEnv() {
  const port = Number(process.env.PORT ?? 4000);
  return {
    port,
    databaseUrl: process.env.DATABASE_URL || undefined,
    /** Embedded database folder when DATABASE_URL is empty (default ./.data/pglite). */
    dataDir: process.env.ORBITRY_DATA_DIR || undefined,
    secretKey: secretKey(),
    publicUrl: process.env.ORBITRY_PUBLIC_URL || `http://localhost:${port}`,
    allowSignup: bool(process.env.ORBITRY_ALLOW_SIGNUP, false),
    /** One-click demo sign-in. On by default in development, forced off in production. */
    demoLogin: process.env.NODE_ENV !== 'production' && bool(process.env.ORBITRY_DEMO_LOGIN, true),
    embeddedWorker: bool(process.env.ORBITRY_EMBEDDED_WORKER, true),
    /** 'remotion' to enable template video rendering (needs @orbitry/video). */
    video: process.env.ORBITRY_VIDEO || '',
    /** Community connectors: comma-separated npm packages or paths. */
    connectors: (process.env.ORBITRY_CONNECTORS ?? '').split(',').filter(Boolean),
    allowPrivateHosts: bool(process.env.ORBITRY_ALLOW_PRIVATE_HOSTS, false),
    syncIntervalMinutes: Number(process.env.SYNC_INTERVAL_MINUTES ?? 60),
  };
}

export type Env = ReturnType<typeof loadEnv>;
