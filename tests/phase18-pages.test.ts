import { generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const p8 = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

/** App Store Connect with two reviews in the last 10 days and two from the 10 days before. */
const fakeAsc = (async (input: string | URL) => {
  const url = String(input);
  if (url.includes('salesReports')) return new Response(null, { status: 404 });
  if (url.includes('customerReviews'))
    return Response.json({
      data: [
        { id: 'n1', attributes: { rating: 1, title: 'Crashes', body: 'Crashes on launch', createdDate: daysAgo(2), territory: 'USA' } },
        { id: 'n2', attributes: { rating: 3, title: 'Ok', body: 'Fine', createdDate: daysAgo(5), territory: 'USA' } },
        { id: 'o1', attributes: { rating: 5, title: 'Love it', body: 'Great', createdDate: daysAgo(12), territory: 'USA' } },
        { id: 'o2', attributes: { rating: 4, title: 'Good', body: 'Good', createdDate: daysAgo(15), territory: 'USA' } },
      ],
    });
  return new Response('unexpected', { status: 500 });
}) as typeof fetch;

describe('phase 18: pages that explain themselves', () => {
  it('reviews summary counts unanswered reviews and compares with the period before', async () => {
    t = await setup({ fetch: fakeAsc });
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

    const res = await t.req('GET', '/v1/reviews?days=10');
    expect(res.json.summary).toMatchObject({
      total: 2,
      averageRating: 2,
      unanswered: 2,
      previous: { total: 2, averageRating: 4.5 },
    });
    // The summary describes the whole period, whatever the list filter.
    const low = await t.req('GET', '/v1/reviews?days=10&maxRating=2');
    expect(low.json.data).toHaveLength(1);
    expect(low.json.summary.unanswered).toBe(2);
  });
});
