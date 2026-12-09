import { checkConnector, checkSyncResult, silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { connector } from './index';

const range = { from: '2026-12-01', to: '2026-12-02' };
const fakeFetch = (async () =>
  Response.json({ days: [{ date: '2026-12-01', active: 120, new: 30 }, { date: '2026-12-02', active: 130, new: 25 }] })) as unknown as typeof fetch;

describe('__ID__', () => {
  it('passes the connector contract', () => {
    expect(checkConnector(connector)).toEqual([]);
  });

  it('maps the API response to Orbitry metrics', async () => {
    const result = await connector.sync!({
      credentials: { apiKey: 'test-key-123456' },
      config: { projectId: 'p1' },
      range,
      fetch: fakeFetch,
      logger: silentLogger,
    });
    expect(checkSyncResult(result, range)).toEqual([]);
    expect(result.metrics).toContainEqual({ date: '2026-12-01', metric: 'active_users', value: 120, mode: 'set', platform: 'all' });
  });
});
