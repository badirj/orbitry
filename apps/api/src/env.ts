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
  const publicUrl = (process.env.ORBITRY_PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, '');
  /** The hosted service (app.orbitry.co): open sign-up, plans and limits, the marketing pages. */
  const cloud = bool(process.env.ORBITRY_CLOUD, false);
  const e = process.env;
  const prices = {
    pro_month: e.STRIPE_PRICE_PRO_MONTHLY,
    pro_year: e.STRIPE_PRICE_PRO_YEARLY,
    studio_month: e.STRIPE_PRICE_STUDIO_MONTHLY,
    studio_year: e.STRIPE_PRICE_STUDIO_YEARLY,
  };
  return {
    port,
    cloud,
    /** Where the dashboard is opened. In development the dashboard runs on :3000 next to the API on :4000. */
    appUrl: (e.ORBITRY_APP_URL || (publicUrl.endsWith(':4000') ? publicUrl.replace(/:4000$/, ':3000') : publicUrl)).replace(/\/$/, ''),
    google: e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET ? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET } : null,
    billing:
      e.STRIPE_SECRET_KEY && e.STRIPE_WEBHOOK_SECRET
        ? { secretKey: e.STRIPE_SECRET_KEY, webhookSecret: e.STRIPE_WEBHOOK_SECRET, prices: Object.fromEntries(Object.entries(prices).filter(([, v]) => v)) as Record<string, string> }
        : null,
    resend: e.RESEND_API_KEY ? { apiKey: e.RESEND_API_KEY, from: e.ORBITRY_EMAIL_FROM || 'Orbitry <hello@orbitry.co>' } : null,
    databaseUrl: process.env.DATABASE_URL || undefined,
    /** Embedded database folder when DATABASE_URL is empty (default ./.data/pglite). */
    dataDir: process.env.ORBITRY_DATA_DIR || undefined,
    secretKey: secretKey(),
    publicUrl,
    /** Anyone can sign up: on by default on the hosted service. */
    allowSignup: bool(process.env.ORBITRY_ALLOW_SIGNUP, cloud),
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
