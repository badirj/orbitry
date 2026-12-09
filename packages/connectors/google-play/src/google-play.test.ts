import { generateKeyPairSync, verify } from 'node:crypto';
import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { googlePlay, mapInstallsCsv, mapPlayReviews, monthsOf } from './index';

const csv = [
  'Date,Package Name,Country,Daily Device Installs,Daily Device Uninstalls,Daily User Installs,Daily User Uninstalls',
  '2026-11-30,com.example.habits,US,9,1,8,1',
  '2026-12-01,com.example.habits,US,12,2,10,2',
  '2026-12-01,com.example.habits,TR,5,0,4,0',
].join('\n');

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const saJson = JSON.stringify({
  type: 'service_account',
  client_email: 'orbitry@project.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
});

describe('google-play', () => {
  it('maps user installs and uninstalls within the range', () => {
    const points = mapInstallsCsv(csv, '2026-12-01', '2026-12-31');
    expect(points).toHaveLength(4);
    expect(points.find((p) => p.country === 'US' && p.metric === 'installs')).toMatchObject({ value: 10, platform: 'android', date: '2026-12-01' });
    expect(points.find((p) => p.country === 'US' && p.metric === 'uninstalls')?.value).toBe(2);
  });

  it('lists months across a year boundary', () => {
    expect(monthsOf('2026-11-20', '2027-01-03')).toEqual(['202611', '202612', '202701']);
  });

  it('exchanges a signed service-account JWT and reads UTF-16 exports per month', async () => {
    const objects: string[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u === 'https://oauth2.googleapis.com/token') {
        const assertion = new URLSearchParams(String(init?.body)).get('assertion')!;
        const [h, p, s] = assertion.split('.');
        expect(verify('sha256', Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s!, 'base64url'))).toBe(true);
        expect(JSON.parse(Buffer.from(p!, 'base64url').toString()).scope).toContain('devstorage.read_only');
        return Response.json({ access_token: 'tok' });
      }
      objects.push(decodeURIComponent(new URL(u).pathname.split('/o/')[1]!));
      if (u.includes('202611')) return new Response('not found', { status: 404 });
      return new Response(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csv, 'utf16le')]));
    }) as typeof fetch;
    const config = googlePlay.configSchema.parse({ bucket: 'gs://pubsite_prod_rev_0123456789/', packageName: 'com.example.habits', syncReviews: false });
    const res = await googlePlay.sync!({ credentials: { serviceAccountJson: saJson }, config, range: { from: '2026-11-28', to: '2026-12-01' }, fetch: f, logger: silentLogger });
    expect(objects).toEqual([
      'stats/installs/installs_com.example.habits_202611_country.csv',
      'stats/installs/installs_com.example.habits_202612_country.csv',
    ]);
    expect(res.metrics.filter((m) => m.metric === 'installs').reduce((s, m) => s + m.value, 0)).toBe(22);
  });
});

describe('google-play reviews', () => {
  it('maps user and developer comments', () => {
    const [r] = mapPlayReviews([
      {
        reviewId: 'gp:1',
        authorName: 'Bo',
        comments: [
          { userComment: { text: '\tToo many ads ', starRating: 2, reviewerLanguage: 'en', appVersionName: '2.0.1', lastModified: { seconds: '1765200000' } } },
          { developerComment: { text: 'We cut them in 2.1', lastModified: { seconds: '1765300000' } } },
        ],
      },
    ]);
    expect(r).toMatchObject({ externalId: 'gp:1', rating: 2, body: 'Too many ads', appVersion: '2.0.1', reply: { body: 'We cut them in 2.1' } });
    expect(r!.createdAt).toBe(new Date(1765200000 * 1000).toISOString());
  });

  it('replies through androidpublisher', async () => {
    const calls: { url: string; body?: string }[] = [];
    const f = (async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: init?.body ? String(init.body) : undefined });
      if (String(input).includes('oauth2')) return Response.json({ access_token: 'ya29' });
      return Response.json({ result: { replyText: 'ok' } });
    }) as typeof fetch;
    const config = googlePlay.configSchema.parse({ bucket: 'pubsite_prod_rev_0123456789', packageName: 'com.example.habits' });
    await googlePlay.reviewActions!.reply({ credentials: { serviceAccountJson: saJson }, config, fetch: f, logger: silentLogger }, { reviewId: 'gp:1', text: 'Thanks' });
    expect(calls[1]).toEqual({
      url: 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.example.habits/reviews/gp%3A1:reply',
      body: JSON.stringify({ replyText: 'Thanks' }),
    });
  });
});
