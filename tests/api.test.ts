import { afterEach, describe, expect, it } from 'vitest';
import { rcEvent, setup } from './helpers';

type Ctx = Awaited<ReturnType<typeof setup>>;
let t: Ctx;
afterEach(async () => t?.close());

const WEBHOOK_SECRET = 'whsec_0123456789abcdef';

async function bootstrap() {
  t = await setup();
  const signup = await t.req('POST', '/v1/auth/signup', {
    email: 'Founder@Example.com',
    password: 'correct horse battery',
    workspaceName: 'Indie Studio',
  });
  expect(signup.status).toBe(201);
  const app = await t.req('POST', '/v1/apps', { name: 'Habit Tracker', iosBundleId: 'com.example.habits' });
  expect(app.status).toBe(201);
  const con = await t.req('POST', '/v1/connections', {
    provider: 'revenuecat',
    appId: app.json.id,
    credentials: { apiKey: 'sk_test_0123456789', projectId: 'proj_1', webhookSecret: WEBHOOK_SECRET },
    test: false,
  });
  expect(con.status).toBe(201);
  return { appId: app.json.id as string, connection: con.json };
}

const hook = (connectionId: string, body: unknown, secret = WEBHOOK_SECRET) =>
  t.req('POST', `/webhooks/${connectionId}`, body, { authorization: `Bearer ${secret}` });

describe('auth', () => {
  it('lets the first user sign up, then closes sign-ups', async () => {
    t = await setup();
    expect((await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' })).status).toBe(201);
    const me = await t.req('GET', '/v1/me');
    expect(me.json.user.email).toBe('a@b.co');
    expect(me.json.workspaces).toHaveLength(1);

    expect((await t.req('POST', '/v1/auth/signup', { email: 'c@d.co', password: '12345678' })).status).toBe(403);
    expect((await t.req('POST', '/v1/auth/logout')).status).toBe(204);
    expect((await t.req('GET', '/v1/me')).status).toBe(401);
    expect((await t.req('POST', '/v1/auth/login', { email: 'a@b.co', password: 'wrong-pass' })).status).toBe(401);
    expect((await t.req('POST', '/v1/auth/login', { email: 'A@B.co', password: '12345678' })).status).toBe(200);
  });
});

describe('connections and webhooks', () => {
  it('never returns credentials and exposes a webhook url', async () => {
    const { connection } = await bootstrap();
    expect(connection.credentialsEnc).toBeUndefined();
    expect(JSON.stringify(connection)).not.toContain('sk_test');
    expect(connection.webhookUrl).toBe(`https://orbitry.test/webhooks/${connection.id}`);
  });

  it('turns RevenueCat webhooks into metrics, idempotently', async () => {
    const { appId, connection } = await bootstrap();

    expect((await hook(connection.id, rcEvent({}), 'wrong-secret-value')).status).toBe(401);

    const trial = rcEvent({ period_type: 'TRIAL', price: 0 });
    expect((await hook(connection.id, trial)).json).toEqual({ accepted: 1, duplicates: 0 });
    expect((await hook(connection.id, trial)).json).toEqual({ accepted: 0, duplicates: 1 });

    await hook(connection.id, rcEvent({ type: 'RENEWAL', is_trial_conversion: true, price: 30 }));
    await hook(connection.id, rcEvent({ type: 'INITIAL_PURCHASE', price: 10, store: 'PLAY_STORE', country_code: 'de' }));
    await hook(connection.id, rcEvent({ type: 'CANCELLATION', price: -10 }));

    const overview = await t.req('GET', `/v1/apps/${appId}/overview?days=7`);
    expect(overview.status).toBe(200);
    expect(overview.json.current).toMatchObject({
      trials_started: 1,
      trial_conversions: 1,
      new_subscriptions: 1,
      refunds: 1,
      revenue: 30,
    });
    expect(overview.json.derived.current.trial_to_paid).toBe(1);

    const today = new Date().toISOString().slice(0, 10);
    const byPlatform = await t.req(
      'GET',
      `/v1/metrics?metrics=revenue&from=${today}&to=${today}&groupBy=platform`,
    );
    const revenue = Object.fromEntries(byPlatform.json.data.map((r: any) => [r.platform, r.metrics.revenue]));
    expect(revenue).toEqual({ ios: 20, android: 10 });
  });
});

describe('sync', () => {
  it('pulls RevenueCat overview snapshots and records errors', async () => {
    let fail = false;
    const fakeFetch = (async (url: string) => {
      expect(String(url)).toContain('/projects/proj_1/metrics/overview');
      if (fail) return new Response('nope', { status: 401 });
      return Response.json({
        metrics: [
          { id: 'mrr', value: 1234.5 },
          { id: 'active_subscriptions', value: 210 },
          { id: 'unknown_metric', value: 1 },
        ],
      });
    }) as typeof fetch;
    t = await setup({ fetch: fakeFetch });
    await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const app = await t.req('POST', '/v1/apps', { name: 'A' });
    const con = await t.req('POST', '/v1/connections', {
      provider: 'revenuecat',
      appId: app.json.id,
      credentials: { apiKey: 'sk_test_0123456789', projectId: 'proj_1' },
    });
    expect(con.status).toBe(201);

    const run = await t.req('POST', `/v1/connections/${con.json.id}/sync`);
    expect(run.status).toBe(200);
    expect(run.json.written).toBe(2);
    // Running twice must overwrite snapshots, not add them up.
    await t.req('POST', `/v1/connections/${con.json.id}/sync`);

    const overview = await t.req('GET', `/v1/apps/${app.json.id}/overview`);
    expect(overview.json.current).toMatchObject({ mrr: 1234.5, active_subscriptions: 210 });

    fail = true;
    expect((await t.req('POST', `/v1/connections/${con.json.id}/sync`)).status).toBe(502);
    const after = await t.req('GET', `/v1/connections/${con.json.id}`);
    expect(after.json.status).toBe('error');
    expect(after.json.lastError).toContain('401');
  });
});

describe('API keys and scopes', () => {
  it('enforces scopes and app restrictions', async () => {
    const { appId } = await bootstrap();
    const other = await t.req('POST', '/v1/apps', { name: 'Other app' });

    const created = await t.req('POST', '/v1/api-keys', {
      name: 'agent',
      scopes: ['apps:read', 'metrics:read'],
      appIds: [appId],
    });
    expect(created.status).toBe(201);
    const key: string = created.json.key;
    expect(key).toMatch(/^orb_/);

    const listed = await t.req('GET', '/v1/api-keys');
    expect(JSON.stringify(listed.json)).not.toContain(key);

    const auth = { authorization: `Bearer ${key}` };
    const apps = await t.req('GET', '/v1/apps', undefined, auth);
    expect(apps.json.data.map((a: any) => a.id)).toEqual([appId]);
    expect((await t.req('GET', `/v1/apps/${other.json.id}`, undefined, auth)).status).toBe(404);
    expect((await t.req('POST', '/v1/apps', { name: 'x' }, auth)).status).toBe(403);
    expect((await t.req('GET', '/v1/connections', undefined, auth)).status).toBe(403);
    // API keys cannot mint more API keys.
    expect((await t.req('POST', '/v1/api-keys', { name: 'x', scopes: ['apps:read'] }, auth)).status).toBe(403);

    await t.req('DELETE', `/v1/api-keys/${created.json.id}`);
    expect((await t.req('GET', '/v1/apps', undefined, auth)).status).toBe(401);

    const audit = await t.req('GET', '/v1/audit-log');
    expect(audit.json.data.map((e: any) => e.action)).toEqual(
      expect.arrayContaining(['app.created', 'connection.created', 'api_key.created', 'api_key.revoked']),
    );
  });
});
