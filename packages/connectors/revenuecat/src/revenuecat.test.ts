import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { mapEvent, revenuecat } from './index';

const base = { id: 'e1', event_timestamp_ms: Date.UTC(2026, 11, 1, 10), store: 'APP_STORE', country_code: 'us' };

describe('mapEvent', () => {
  it('counts a trial start without revenue', () => {
    const points = mapEvent({ ...base, type: 'INITIAL_PURCHASE', period_type: 'TRIAL', price: 0 });
    expect(points).toEqual([
      expect.objectContaining({ metric: 'trials_started', value: 1, date: '2026-12-01', platform: 'ios', country: 'US' }),
    ]);
  });

  it('counts a trial conversion with revenue', () => {
    const points = mapEvent({ ...base, type: 'RENEWAL', is_trial_conversion: true, price: 29.99, store: 'PLAY_STORE' });
    expect(points.map((p) => [p.metric, p.value, p.platform])).toEqual([
      ['trial_conversions', 1, 'android'],
      ['revenue', 29.99, 'android'],
    ]);
  });

  it('treats a negative-price cancellation as a refund', () => {
    const points = mapEvent({ ...base, type: 'CANCELLATION', price: -9.99 });
    expect(Object.fromEntries(points.map((p) => [p.metric, p.value]))).toEqual({
      refunds: 1,
      refund_amount: 9.99,
      revenue: -9.99,
    });
  });

  it('ignores events that carry no metric', () => {
    expect(mapEvent({ ...base, type: 'EXPIRATION' })).toEqual([]);
  });
});

describe('handleWebhook', () => {
  const credentials = { apiKey: 'sk_xxxxxxxxxxxx', projectId: 'proj1', webhookSecret: 'whsec_0123456789abcdef' };
  const body = JSON.stringify({ event: { ...base, type: 'INITIAL_PURCHASE', price: 4.99, environment: 'PRODUCTION' } });

  it('rejects a wrong authorization header', async () => {
    await expect(
      revenuecat.handleWebhook!({
        credentials,
        config: { includeSandbox: false },
        request: { headers: { authorization: 'Bearer nope' }, rawBody: body },
        logger: silentLogger,
      }),
    ).rejects.toThrow(/authentication/i);
  });

  it('accepts the shared secret and drops sandbox metrics by default', async () => {
    const sandbox = JSON.stringify({ event: { ...base, type: 'INITIAL_PURCHASE', price: 4.99, environment: 'SANDBOX' } });
    const [event] = await revenuecat.handleWebhook!({
      credentials,
      config: { includeSandbox: false },
      request: { headers: { authorization: `Bearer ${credentials.webhookSecret}` }, rawBody: sandbox },
      logger: silentLogger,
    });
    expect(event?.externalId).toBe('e1');
    expect(event?.metrics).toEqual([]);
  });
});
