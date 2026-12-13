import { memoryMailer } from '@orbitry/core';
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
const signup = (email = 'owner@studio.co', password = 'correct horse battery') =>
  t!.req('POST', '/v1/auth/signup', { email, password, name: 'Ada Lovelace', workspaceName: 'Studio' });

describe('email confirmation', () => {
  it('sends a welcome link on sign-up and confirms the email once', async () => {
    const mailer = memoryMailer();
    t = await setup({ mailer, cloud: true });
    expect((await signup()).status).toBe(201);
    expect((await t.req('GET', '/v1/me')).json.user.emailVerified).toBe(false);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ to: 'owner@studio.co', subject: expect.stringMatching(/Welcome/) });
    const link = mailer.sent[0]!.action!.url;
    expect(link).toMatch(/^https:\/\/app\.orbitry\.test\/verify-email\?token=orbv_/);
    const token = new URL(link).searchParams.get('token')!;

    expect((await t.req('POST', '/v1/auth/verify', { token })).json).toEqual({ verified: true, email: 'owner@studio.co' });
    expect((await t.req('GET', '/v1/me')).json.user.emailVerified).toBe(true);
    expect((await t.req('POST', '/v1/auth/verify', { token })).status).toBe(400);
    // Nothing left to confirm.
    expect((await t.req('POST', '/v1/me/verify-email')).json).toEqual({ sent: false, verified: true });
  });

  it('sends the link again on request, and a reset also proves the email', async () => {
    const mailer = memoryMailer();
    t = await setup({ mailer });
    await signup();
    expect((await t.req('POST', '/v1/me/verify-email')).json).toEqual({ sent: true, verified: false });
    expect(mailer.sent).toHaveLength(2);

    await t.req('POST', '/v1/auth/logout');
    await t.req('POST', '/v1/auth/forgot', { email: 'owner@studio.co' });
    const token = new URL(mailer.sent[2]!.action!.url).searchParams.get('token')!;
    await t.req('POST', '/v1/auth/reset', { token, password: 'a brand new password' });
    expect((await t.req('GET', '/v1/me')).json.user.emailVerified).toBe(true);
  });

  it('takes an unconfirmed account back for the real owner when they sign in with Google', async () => {
    const f = (async (u: string | URL) =>
      String(u).includes('token') ? json({ access_token: 'at' }) : json({ sub: 'g-real', email: 'victim@studio.co', email_verified: true })) as unknown as typeof fetch;
    t = await setup({ google: { clientId: 'cid', clientSecret: 's' }, fetch: f, cloud: true });

    // Someone signs up with an email that is not theirs and never confirms it.
    expect((await signup('victim@studio.co', 'attacker password 1')).status).toBe(201);
    const attackerCookie = t.cookie();
    t.setCookie('');

    // The owner of the inbox signs in with Google.
    const state = new URL((await t.req('GET', '/auth/google')).headers.get('location')!).searchParams.get('state')!;
    expect((await t.req('GET', `/auth/google/callback?code=x&state=${state}`)).status).toBe(302);
    expect((await t.req('GET', '/v1/me')).json.user.emailVerified).toBe(true);

    // The squatter's session and password no longer work.
    t.setCookie(attackerCookie);
    expect((await t.req('GET', '/v1/me')).status).toBe(401);
    t.setCookie('');
    expect((await t.req('POST', '/v1/auth/login', { email: 'victim@studio.co', password: 'attacker password 1' })).status).toBe(401);
  });

  it('keeps the password of a confirmed account when Google is linked', async () => {
    const f = (async (u: string | URL) =>
      String(u).includes('token') ? json({ access_token: 'at' }) : json({ sub: 'g-1', email: 'owner@studio.co', email_verified: true })) as unknown as typeof fetch;
    t = await setup({ google: { clientId: 'cid', clientSecret: 's' }, fetch: f });
    await signup();
    await t.handle.db.update(tables.users).set({ emailVerifiedAt: new Date() }).where(eq(tables.users.email, 'owner@studio.co'));
    await t.req('POST', '/v1/auth/logout');
    const state = new URL((await t.req('GET', '/auth/google')).headers.get('location')!).searchParams.get('state')!;
    await t.req('GET', `/auth/google/callback?code=x&state=${state}`);
    await t.req('POST', '/v1/auth/logout');
    expect((await t.req('POST', '/v1/auth/login', { email: 'owner@studio.co', password: 'correct horse battery' })).status).toBe(200);
  });
});
