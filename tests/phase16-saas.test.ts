import { createHmac } from 'node:crypto';
import { memoryMailer, rankMoves, verifyStripeSignature } from '@orbitry/core';
import { tables } from '@orbitry/db';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>> | undefined;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function signup(email = 'owner@studio.co') {
  const res = await t!.req('POST', '/v1/auth/signup', { email, password: 'correct horse battery', workspaceName: 'Studio' });
  expect(res.status).toBe(201);
  return res.json as { userId: string; workspaceId: string };
}

describe('plans', () => {
  it('limits nothing on a self-hosted server', async () => {
    t = await setup();
    await signup();
    for (const name of ['A', 'B', 'C']) expect((await t.req('POST', '/v1/apps', { name })).status).toBe(201);
    const b = (await t.req('GET', '/v1/billing')).json;
    expect(b).toMatchObject({ cloud: false, canPurchase: false, plan: 'free', limits: { apps: null }, usage: { apps: 3 } });
  });

  it('holds the hosted Free plan to its limits, with an upgrade hint', async () => {
    t = await setup({ cloud: true });
    await signup();
    const app = (await t.req('POST', '/v1/apps', { name: 'Habit' })).json;
    const second = await t.req('POST', '/v1/apps', { name: 'Second' });
    expect(second.status).toBe(402);
    expect(second.json.error).toMatchObject({ code: 'plan_limit', details: { limit: 'apps', max: 1, plan: 'free', upgradeTo: 'pro' } });
    expect(second.json.error.message).toMatch(/Free plan includes 1 app\. Pro has 3/);

    const con = (i: number) => t!.req('POST', '/v1/connections', { provider: 'custom', appId: app.id, credentials: { token: `token-${i}-`.padEnd(30, 'x') }, test: false });
    for (const i of [1, 2, 3]) expect((await con(i)).status).toBe(201);
    expect((await con(4)).status).toBe(402);
    // Demo data does not count as a source.
    expect((await t.req('POST', '/v1/connections', { provider: 'sandbox', appId: app.id, credentials: {}, test: false })).status).toBe(201);
    expect((await t.req('POST', '/v1/invites', { email: 'mate@studio.co', role: 'member' })).status).toBe(402);
    expect((await t.req('GET', '/v1/billing')).json).toMatchObject({ cloud: true, limits: { apps: 1, connections: 3 }, usage: { apps: 1, connections: 3, members: 1 } });
  });
});

describe('billing with Stripe', () => {
  const secret = 'whsec_test_123';
  const billing = { secretKey: 'sk_test_123', webhookSecret: secret, prices: { pro_month: 'price_pro_m', pro_year: 'price_pro_y', studio_month: 'price_studio_m' } };
  const sign = (body: string, at = Math.floor(Date.now() / 1000)) => `t=${at},v1=${createHmac('sha256', secret).update(`${at}.${body}`).digest('hex')}`;

  it('checks Stripe signatures', () => {
    const body = '{"a":1}';
    expect(verifyStripeSignature(body, sign(body), secret)).toBe(true);
    expect(verifyStripeSignature('{"a":2}', sign(body), secret)).toBe(false);
    expect(verifyStripeSignature(body, sign(body, Math.floor(Date.now() / 1000) - 600), secret)).toBe(false);
    expect(verifyStripeSignature(body, undefined, secret)).toBe(false);
  });

  it('sells a plan through Checkout and follows the subscription', async () => {
    const calls: { url: string; body: URLSearchParams | null }[] = [];
    const f = (async (u: string | URL, init?: RequestInit) => {
      const url = String(u);
      calls.push({ url, body: init?.body ? new URLSearchParams(String(init.body)) : null });
      if (url.endsWith('/v1/customers')) return json({ id: 'cus_1' });
      if (url.endsWith('/v1/checkout/sessions')) return json({ url: 'https://checkout.stripe.com/c/pay/cs_1' });
      if (url.endsWith('/v1/billing_portal/sessions')) return json({ url: 'https://billing.stripe.com/p/session/1' });
      return json({ error: { message: 'unexpected' } }, 400);
    }) as unknown as typeof fetch;
    t = await setup({ cloud: true, billing, fetch: f });
    const { workspaceId } = await signup();

    expect((await t.req('POST', '/v1/billing/checkout', { plan: 'studio', interval: 'year' })).status).toBe(400);
    const res = await t.req('POST', '/v1/billing/checkout', { plan: 'pro', interval: 'month' });
    expect(res.json).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_1' });
    const session = calls.find((c) => c.url.endsWith('/checkout/sessions'))!.body!;
    expect(Object.fromEntries(session)).toMatchObject({
      mode: 'subscription',
      customer: 'cus_1',
      client_reference_id: workspaceId,
      'line_items[0][price]': 'price_pro_m',
      'subscription_data[metadata][workspaceId]': workspaceId,
      success_url: 'https://app.orbitry.test/settings/billing?checkout=done',
    });

    const hook = (event: unknown, signature?: string) => {
      const body = JSON.stringify(event);
      return t!.req('POST', '/billing/stripe', body, { 'stripe-signature': signature ?? sign(body), 'content-type': 'application/json' });
    };
    const sub = { id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at_period_end: false, metadata: { workspaceId }, items: { data: [{ price: { id: 'price_pro_m' }, current_period_end: 1_900_000_000 }] } };
    expect((await hook({ type: 'customer.subscription.created', data: { object: sub } }, 't=1,v1=bad')).status).toBe(401);
    expect((await hook({ type: 'customer.subscription.created', data: { object: sub } })).status).toBe(200);
    const b = (await t.req('GET', '/v1/billing')).json;
    expect(b).toMatchObject({ plan: 'pro', status: 'active', interval: 'month', limits: { apps: 3, connections: null }, hasBillingAccount: true });
    expect((await t.req('POST', '/v1/apps', { name: 'One' })).status).toBe(201);
    expect((await t.req('POST', '/v1/apps', { name: 'Two' })).status).toBe(201);
    expect((await t.req('POST', '/v1/billing/portal')).json).toEqual({ url: 'https://billing.stripe.com/p/session/1' });

    // Cancelled: back to Free. Data stays; adding more is refused.
    await hook({ type: 'customer.subscription.deleted', data: { object: { ...sub, status: 'canceled', metadata: {} } } });
    expect((await t.req('GET', '/v1/billing')).json).toMatchObject({ plan: 'free', status: 'canceled' });
    expect((await t.req('POST', '/v1/apps', { name: 'Three' })).status).toBe(402);
    const [ws] = await t.handle.db.select().from(tables.workspaces).where(eq(tables.workspaces.id, workspaceId));
    expect(ws!.stripeCustomerId).toBe('cus_1');
  });

  it('lets only the owner buy', async () => {
    t = await setup({ cloud: true });
    await signup();
    expect((await t.req('POST', '/v1/billing/checkout', { plan: 'pro' })).json.error.message).toMatch(/not on sale/);
  });
});

describe('accounts', () => {
  it('resets a forgotten password by email, once', async () => {
    const mailer = memoryMailer();
    t = await setup({ mailer });
    await signup('Owner@Studio.co');
    await t.req('POST', '/v1/auth/logout');
    mailer.sent.length = 0; // the sign-up confirmation
    expect((await t.req('POST', '/v1/auth/forgot', { email: 'nobody@studio.co' })).json).toEqual({ sent: true });
    expect(mailer.sent).toHaveLength(0);
    await t.req('POST', '/v1/auth/forgot', { email: 'OWNER@studio.co' });
    expect(mailer.sent).toHaveLength(1);
    const link = mailer.sent[0]!.action!.url;
    expect(link).toMatch(/^https:\/\/app\.orbitry\.test\/reset-password\?token=orbr_/);
    const token = new URL(link).searchParams.get('token')!;

    expect((await t.req('POST', '/v1/auth/reset', { token, password: 'short' })).status).toBe(400);
    expect((await t.req('POST', '/v1/auth/reset', { token, password: 'a brand new password' })).status).toBe(200);
    expect((await t.req('GET', '/v1/me')).status).toBe(200);
    expect((await t.req('POST', '/v1/auth/reset', { token, password: 'another new password' })).json.error.message).toMatch(/expired or was already used/);
    await t.req('POST', '/v1/auth/logout');
    expect((await t.req('POST', '/v1/auth/login', { email: 'owner@studio.co', password: 'a brand new password' })).status).toBe(200);
  });

  it('emails invites when email is set up', async () => {
    const mailer = memoryMailer();
    t = await setup({ mailer });
    await signup();
    mailer.sent.length = 0; // the sign-up confirmation
    const res = await t.req('POST', '/v1/invites', { email: 'mate@studio.co', role: 'member' });
    expect(res.json.emailed).toBe(true);
    expect(mailer.sent[0]).toMatchObject({ to: 'mate@studio.co', subject: expect.stringMatching(/invited you to Studio/) });
    expect(mailer.sent[0]!.action!.url).toBe(`https://app.orbitry.test${res.json.acceptUrl}`);
  });

  it('signs in with Google: creates the account, then finds it again', async () => {
    let profile: Record<string, unknown> = { sub: 'g-1', email: 'Founder@Gmail.com', email_verified: true, name: 'Ada Lovelace' };
    const f = (async (u: string | URL, init?: RequestInit) => {
      const url = String(u);
      if (url === 'https://oauth2.googleapis.com/token') {
        const body = new URLSearchParams(String(init!.body));
        expect(body.get('redirect_uri')).toBe('https://orbitry.test/auth/google/callback');
        return body.get('code') === 'good' ? json({ access_token: 'at' }) : json({ error: 'invalid_grant' }, 400);
      }
      if (url === 'https://openidconnect.googleapis.com/v1/userinfo') return json(profile);
      return json({}, 404);
    }) as unknown as typeof fetch;
    t = await setup({ google: { clientId: 'cid.apps.googleusercontent.com', clientSecret: 'secret' }, fetch: f, cloud: true });
    expect((await t.req('GET', '/v1/auth/options')).json).toMatchObject({ google: true, signup: true, cloud: true });

    const start = async () => {
      const res = await t!.req('GET', '/auth/google');
      expect(res.status).toBe(302);
      const to = new URL(res.headers.get('location')!);
      expect(to.host).toBe('accounts.google.com');
      expect(to.searchParams.get('client_id')).toBe('cid.apps.googleusercontent.com');
      return to.searchParams.get('state')!;
    };
    const back = (state: string, code = 'good') => t!.req('GET', `/auth/google/callback?code=${code}&state=${state}`);

    let state = await start();
    expect((await back('forged')).headers.get('location')).toMatch(/\/login\?error=/);
    state = await start();
    let res = await back(state);
    expect(res.headers.get('location')).toBe('https://app.orbitry.test/welcome');
    const me = (await t.req('GET', '/v1/me')).json;
    expect(me.user).toMatchObject({ email: 'founder@gmail.com', name: 'Ada Lovelace' });
    expect(me.workspaces[0].name).toBe("Ada's studio");

    await t.req('POST', '/v1/auth/logout');
    res = await back(await start());
    expect(res.headers.get('location')).toBe('https://app.orbitry.test/');

    await t.req('POST', '/v1/auth/logout');
    profile = { ...profile, sub: 'g-2', email: 'new@gmail.com', email_verified: false };
    res = await back(await start());
    expect(decodeURIComponent(res.headers.get('location')!)).toMatch(/Verify this email with Google/);
  });

  it('links Google to an existing password account and respects closed sign-ups', async () => {
    const f = (async (u: string | URL) =>
      String(u).includes('token') ? json({ access_token: 'at' }) : json({ sub: 'g-9', email: 'owner@studio.co', email_verified: true })) as unknown as typeof fetch;
    t = await setup({ google: { clientId: 'cid', clientSecret: 's' }, fetch: f });
    await signup();
    await t.req('POST', '/v1/auth/logout');
    const state = new URL((await t.req('GET', '/auth/google')).headers.get('location')!).searchParams.get('state')!;
    const res = await t.req('GET', `/auth/google/callback?code=x&state=${state}`);
    expect(res.headers.get('location')).toBe('https://app.orbitry.test/');
    const [user] = await t.handle.db.select().from(tables.users).where(eq(tables.users.email, 'owner@studio.co'));
    expect(user!.googleSub).toBe('g-9');
  });
});

describe('market moves', () => {
  it('finds climbs, drops and top-10 entries', () => {
    const p = (iosAppStoreId: string, date: string, rank: number | null) => ({ keywordId: 'kw1', term: 'habit tracker', country: 'US', iosAppStoreId, date, rank });
    const moves = rankMoves([p('a', day(7), 41), p('a', day(0), 14), p('b', day(7), 12), p('b', day(0), 8), p('c', day(7), 5), p('c', day(0), 30), p('d', day(7), 20), p('d', day(0), 18), p('e', day(7), 30), p('e', day(0), null)]);
    const by = Object.fromEntries(moves.map((m) => [m.point.iosAppStoreId, m.kind]));
    expect(by).toEqual({ a: 'climb', b: 'top10', c: 'drop', e: 'drop' });
  });

  it('merges new ads, listing changes and rank moves, and blurs past the Free plan', async () => {
    t = await setup({ cloud: true });
    const { workspaceId } = await signup();
    const app = (await t.req('POST', '/v1/apps', { name: 'Streaks', iosAppStoreId: '963034692' })).json;
    const db = t.handle.db;
    await db.insert(tables.competitors).values({ id: 'cpt_1', workspaceId, name: 'Cal AI', iosAppStoreId: '6480417616', iconUrl: 'https://img/cal.png' });
    const ad = (id: string, startedAt: Date) => ({ id, workspaceId, competitorId: 'cpt_1', source: 'meta-ad-library', externalId: id, startedAt });
    await db.insert(tables.competitorAds).values([ad('a1', new Date(Date.now() - 86_400_000)), ad('a2', new Date(Date.now() - 86_400_000)), ad('old', new Date('2025-01-01'))]);
    await db.insert(tables.storeEvents).values([
      { id: 'sev_1', workspaceId, iosAppStoreId: '6480417616', country: 'US', appName: 'Cal AI', kind: 'version', fromValue: '2.0', toValue: '2.1', at: new Date(Date.now() - 2 * 86_400_000) },
      { id: 'sev_2', workspaceId, iosAppStoreId: '6480417616', country: 'US', appName: 'Cal AI', kind: 'reviews', fromValue: '10000', toValue: '11400', at: new Date(Date.now() - 3 * 86_400_000) },
    ]);
    await db.insert(tables.asoKeywords).values({ id: 'kw_1', workspaceId, appId: app.id, term: 'habit tracker', country: 'US' });
    await db.insert(tables.asoRanks).values([
      { keywordId: 'kw_1', date: day(6), iosAppStoreId: '963034692', rank: 41, results: 200 },
      { keywordId: 'kw_1', date: day(4), iosAppStoreId: '963034692', rank: 14, results: 200 },
    ]);

    const res = (await t.req('GET', '/v1/moves')).json;
    expect(res.data.map((m: { title: string }) => m.title)).toEqual([
      'Cal AI launched 2 new ads',
      'Cal AI shipped version 2.1',
      'Cal AI gained 1.4K ratings in a day',
      'Streaks climbed 27 spots for "habit tracker"',
    ]);
    expect(res.data[3]).toMatchObject({ mine: true, detail: '#41 → #14', href: `/apps/${app.id}` });
    expect(res.lockedCount).toBe(0);

    // Seven more events: the Free plan shows five in full.
    await db.insert(tables.storeEvents).values(
      Array.from({ length: 7 }, (_, i) => ({ id: `sev_x${i}`, workspaceId, iosAppStoreId: '6480417616', country: 'US', appName: 'Cal AI', kind: 'screenshots' as const, fromValue: '5', toValue: '6', at: new Date(Date.now() - (5 + i) * 86_400_000) })),
    );
    const locked = (await t.req('GET', '/v1/moves')).json;
    expect(locked.lockedCount).toBe(6);
    expect(locked.data[5]).toMatchObject({ locked: true, appName: '', title: 'Upgrade to see this move', href: null });
  });
});
