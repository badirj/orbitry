import { generateKeyPairSync } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { appStoreConnect, ascToken, mapSalesReport } from './index';

const HEAD = ['Provider', 'SKU', 'Title', 'Product Type Identifier', 'Units', 'Begin Date', 'End Date', 'Country Code', 'Apple Identifier', 'Parent Identifier'].join('\t');
const line = (type: string, units: number, country: string, appleId = '123456') =>
  ['APPLE', 'sku', 'Habits', type, units, '12/01/2026', '12/01/2026', country, appleId, ''].join('\t');
const tsv = [HEAD, line('1', 10, 'US'), line('1F', 5, 'US'), line('3', 4, 'US'), line('7', 99, 'US'), line('1', 3, 'TR'), line('1', 50, 'US', '999')].join('\n');

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const credentials = { issuerId: '69a6de70-0000-47e3-e053-5b8c7c11a4d1', keyId: 'ABC123XYZ9', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };

describe('app-store-connect', () => {
  it('counts first-time downloads and redownloads for the configured app only', () => {
    const points = mapSalesReport(tsv, '123456', '2026-12-01');
    const get = (metric: string, country: string) => points.find((p) => p.metric === metric && p.country === country)?.value;
    expect(get('installs', 'US')).toBe(15);
    expect(get('redownloads', 'US')).toBe(4);
    expect(get('installs', 'TR')).toBe(3);
    expect(points.every((p) => p.platform === 'ios' && p.date === '2026-12-01' && p.mode === 'set')).toBe(true);
    expect(points.some((p) => p.value === 99 || p.value === 50)).toBe(false);
  });

  it('builds a short-lived ES256 token for appstoreconnect-v1', () => {
    const [h, p] = ascToken(credentials, 1000).split('.');
    expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toMatchObject({ alg: 'ES256', kid: 'ABC123XYZ9' });
    expect(JSON.parse(Buffer.from(p!, 'base64url').toString())).toEqual({ iss: credentials.issuerId, iat: 1000, exp: 1900, aud: 'appstoreconnect-v1' });
  });

  it('downloads one gzip report per day and skips unpublished days', async () => {
    const urls: URL[] = [];
    const f = (async (url: URL) => {
      urls.push(new URL(String(url)));
      if (url.searchParams.get('filter[reportDate]') === '2026-12-02') return new Response('{"errors":[]}', { status: 404 });
      return new Response(gzipSync(tsv));
    }) as unknown as typeof fetch;
    const config = appStoreConnect.configSchema.parse({ vendorNumber: '85000000', appleId: '123456' });
    const res = await appStoreConnect.sync!({ credentials, config, range: { from: '2026-12-01', to: '2026-12-02' }, fetch: f, logger: silentLogger });
    expect(urls).toHaveLength(2);
    expect(urls[0]!.searchParams.get('filter[reportType]')).toBe('SALES');
    expect(urls[0]!.searchParams.get('filter[vendorNumber]')).toBe('85000000');
    expect(res.metrics.filter((m) => m.metric === 'installs').reduce((s, m) => s + m.value, 0)).toBe(18);
  });
});
