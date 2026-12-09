import { generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const p8 = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

function fakeAsc() {
  const posts: any[] = [];
  const now = new Date();
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === 'POST') {
      posts.push(JSON.parse(String(init.body)));
      return Response.json({ data: { id: 'resp' } }, { status: 201 });
    }
    if (url.includes('salesReports')) return new Response(null, { status: 404 });
    if (url.includes('customerReviews')) {
      return Response.json({
        data: [
          { id: 'r1', attributes: { rating: 1, title: 'Crashes', body: 'Crashes when I open stats', reviewerNickname: 'ann', createdDate: now.toISOString(), territory: 'USA' } },
          { id: 'r2', attributes: { rating: 5, title: 'Great', body: 'Love it', createdDate: now.toISOString(), territory: 'TUR' } },
        ],
      });
    }
    return new Response('unexpected', { status: 500 });
  }) as typeof fetch;
  return { f, posts };
}

describe('reviews', () => {
  it('syncs reviews, and agent replies wait for approval before posting', async () => {
    const g = fakeAsc();
    t = await setup({ fetch: g.f });
    await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
    const app = await t.req('POST', '/v1/apps', { name: 'Habits' });
    const con = await t.req('POST', '/v1/connections', {
      provider: 'app-store-connect',
      appId: app.json.id,
      credentials: { issuerId: '57246542-96fe-1a63-e053-0824d011072a', keyId: '2X9R4HXF34', privateKey: p8 },
      config: { vendorNumber: '85000000', appleId: '123456' },
      test: false,
    });
    expect((await t.req('POST', `/v1/connections/${con.json.id}/sync`)).status).toBe(200);
    // Second sync must not duplicate.
    await t.req('POST', `/v1/connections/${con.json.id}/sync`);

    const all = await t.req('GET', `/v1/reviews?appId=${app.json.id}`);
    expect(all.json.summary).toMatchObject({ total: 2, averageRating: 3, byRating: { 1: 1, 5: 1 } });
    const bad = await t.req('GET', '/v1/reviews?maxRating=2&unanswered=true');
    expect(bad.json.data).toHaveLength(1);
    const review = bad.json.data[0];

    const key = (await t.req('POST', '/v1/api-keys', { name: 'support agent', scopes: ['reviews:read', 'reviews:write'] })).json.key;
    const asAgent = (m: string, p: string, b?: unknown) => t.req(m, p, b, { authorization: `Bearer ${key}` });
    const tooLong = await asAgent('POST', '/v1/actions', { kind: 'review.reply', params: { reviewId: review.id, text: 'x'.repeat(6000) } });
    expect(tooLong.status).toBe(400);

    const req = await asAgent('POST', '/v1/actions', {
      kind: 'review.reply',
      params: { reviewId: review.id, text: 'Sorry! Fixed in 2.1, please update.' },
      reason: '1-star crash report',
    });
    expect(req.json.status).toBe('pending');
    expect(g.posts).toHaveLength(0);

    const done = await t.req('POST', `/v1/actions/${req.json.id}/approve`);
    expect(done.json.status).toBe('executed');
    expect(g.posts[0].data.relationships.review.data.id).toBe('r1');
    expect((await t.req('GET', '/v1/reviews?unanswered=true')).json.data.map((r: any) => r.externalId)).toEqual(['r2']);

    // Owners reply directly from the dashboard.
    const own = await t.req('POST', '/v1/actions', { kind: 'review.reply', params: { reviewId: all.json.data.find((r: any) => r.externalId === 'r2').id, text: 'Thank you!' } });
    expect(own.json.status).toBe('executed');
  });
});
