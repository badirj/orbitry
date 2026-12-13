import type { ConnectorRegistry } from '@orbitry/registry';
import { createApp } from '@orbitry/api';
import { createCore, memoryStorage, silentLogger, type AiProvider, type Mailer, type StripeBillingConfig, type VideoRenderer } from '@orbitry/core';
import { createDb } from '@orbitry/db';

export async function setup(
  opts: {
    fetch?: typeof fetch;
    videoRenderer?: VideoRenderer;
    registry?: ConnectorRegistry;
    ai?: AiProvider | null;
    demoLogin?: boolean;
    cloud?: boolean;
    allowSignup?: boolean;
    mailer?: Mailer;
    billing?: StripeBillingConfig;
    google?: { clientId: string; clientSecret: string };
  } = {},
) {
  const handle = createDb({ dataDir: 'memory://' });
  await handle.migrate();
  const core = createCore({
    db: handle.db,
    secretKey: 'test-secret',
    logger: silentLogger,
    fetch: opts.fetch,
    publicUrl: 'https://orbitry.test',
    storage: memoryStorage(),
    videoRenderer: opts.videoRenderer,
    registry: opts.registry,
    ai: opts.ai,
    demoLogin: opts.demoLogin,
    cloud: opts.cloud,
    allowSignup: opts.allowSignup ?? opts.cloud,
    mailer: opts.mailer,
    billing: opts.billing,
    google: opts.google,
    appUrl: 'https://app.orbitry.test',
  });
  const app = createApp(core);
  let cookie = '';

  async function req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await app.request(path, {
      method,
      headers: {
        'x-orbitry-client': 'test',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    for (const set of res.headers.getSetCookie()) {
      const [pair] = set.split(';');
      const [name] = pair!.split('=');
      const rest = cookie.split('; ').filter((x) => x && !x.startsWith(`${name}=`));
      cookie = (/=$/.test(pair!) || /max-age=0|expires=thu, 01 jan 1970/i.test(set) ? rest : [...rest, pair!]).join('; ');
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, json, headers: res.headers };
  }

  return { handle, core, app, req, cookie: () => cookie, setCookie: (v: string) => void (cookie = v), close: () => handle.close() };
}

export function rcEvent(overrides: Record<string, unknown>) {
  return {
    api_version: '1.0',
    event: {
      id: crypto.randomUUID(),
      type: 'INITIAL_PURCHASE',
      event_timestamp_ms: Date.now(),
      environment: 'PRODUCTION',
      period_type: 'NORMAL',
      price: 9.99,
      store: 'APP_STORE',
      country_code: 'tr',
      ...overrides,
    },
  };
}
