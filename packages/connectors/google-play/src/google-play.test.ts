import { generateKeyPairSync, verify } from 'node:crypto';
import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { googlePlay, mapInstallsCsv, monthsOf } from './index';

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
    const config = googlePlay.configSchema.parse({ bucket: 'gs://pubsite_prod_rev_0123456789/', packageName: 'com.example.habits' });
    const res = await googlePlay.sync!({ credentials: { serviceAccountJson: saJson }, config, range: { from: '2026-11-28', to: '2026-12-01' }, fetch: f, logger: silentLogger });
    expect(objects).toEqual([
      'stats/installs/installs_com.example.habits_202611_country.csv',
      'stats/installs/installs_com.example.habits_202612_country.csv',
    ]);
    expect(res.metrics.filter((m) => m.metric === 'installs').reduce((s, m) => s + m.value, 0)).toBe(22);
  });
});
