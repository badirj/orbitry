import { ConnectorAuthError, ConnectorError, defineConnector, safeEqual, toNumber, utcDay, type MetricPoint, type Platform, type WebhookEvent } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  authorization: z
    .string()
    .min(8)
    .describe('A secret you also paste into Adapty > Integrations > Webhooks as the "Authorization header value" (production)'),
});

const configSchema = z.object({
  includeSandbox: z.boolean().default(false).describe('Also count sandbox (test) purchases'),
});

const eventSchema = z.looseObject({
  event_type: z.string().optional(),
  event_datetime: z.string().optional(),
  profile_id: z.string().optional(),
  event_properties: z
    .looseObject({
      profile_event_id: z.string().optional(),
      transaction_id: z.string().optional(),
      environment: z.string().optional(),
      store: z.string().optional(),
      store_country: z.string().nullish(),
      profile_country: z.string().nullish(),
      price_usd: z.union([z.number(), z.string()]).nullish(),
    })
    .optional(),
});
type AdaptyEvent = z.infer<typeof eventSchema>;

const STORES: Record<string, Platform> = { app_store: 'ios', play_store: 'android', stripe: 'web', paddle: 'web' };

/** Turn one Adapty event into metric increments. Exported for tests. */
export function mapEvent(e: AdaptyEvent): MetricPoint[] {
  const p = e.event_properties ?? {};
  const at = e.event_datetime ? new Date(e.event_datetime) : new Date();
  const base = {
    date: utcDay(Number.isNaN(at.getTime()) ? Date.now() : at),
    mode: 'increment' as const,
    platform: STORES[p.store ?? ''] ?? ('other' as Platform),
    country: (p.store_country || p.profile_country || 'ZZ').toUpperCase(),
    source: 'adapty',
  };
  const price = toNumber(p.price_usd);
  const count = (metric: MetricPoint['metric']): MetricPoint => ({ ...base, metric, value: 1 });
  const money = (metric: MetricPoint['metric'], v: number): MetricPoint[] => (v ? [{ ...base, metric, value: v }] : []);
  switch (e.event_type) {
    case 'trial_started':
      return [count('trials_started')];
    case 'trial_converted':
      return [count('trial_conversions'), ...money('revenue', price)];
    case 'subscription_started':
    case 'subscription_initial_purchase':
      // Google Play can send zero prices here; zero is not revenue.
      return [count('new_subscriptions'), ...money('revenue', price)];
    case 'subscription_renewed':
      return [count('renewals'), ...money('revenue', price)];
    case 'non_subscription_purchase':
      return [count('purchases'), ...money('revenue', price)];
    case 'subscription_refunded':
    case 'non_subscription_purchase_refunded':
      return [count('refunds'), ...money('refund_amount', price), ...money('revenue', -price)];
    case 'subscription_renewal_cancelled':
    case 'trial_renewal_cancelled':
      return [count('cancellations')];
    case 'billing_issue_detected':
      return [count('billing_issues')];
    default:
      return [];
  }
}

export const adapty = defineConnector({
  id: 'adapty',
  category: 'revenue',
  name: 'Adapty',
  description: 'Subscription revenue, trials, renewals, refunds and cancellations from Adapty webhooks, as they happen.',
  docsUrl: 'https://adapty.io/docs/webhook',
  capabilities: ['webhooks'],
  scope: 'app',
  credentialsSchema,
  configSchema,

  async handleWebhook({ credentials, config, request, logger }) {
    // Adapty sends the header exactly as typed in its dashboard; accept it with or without "Bearer ".
    const header = (request.headers['authorization'] ?? '').replace(/^Bearer\s+/i, '');
    if (!safeEqual(header, credentials.authorization.replace(/^Bearer\s+/i, ''))) throw new ConnectorAuthError();
    let raw: unknown;
    try {
      raw = JSON.parse(request.rawBody || '{}');
    } catch {
      throw new ConnectorError('Invalid Adapty webhook payload', 400);
    }
    const e = eventSchema.parse(raw);
    // Saving the URL in Adapty sends {} first: answer 200 with nothing to record.
    if (!e.event_type) return [];
    const p = e.event_properties ?? {};
    const sandbox = (p.environment ?? '').toLowerCase() === 'sandbox';
    if (sandbox && !config.includeSandbox) logger.info('Skipping sandbox Adapty event', { type: e.event_type });
    const event: WebhookEvent = {
      externalId: p.profile_event_id ?? `${p.transaction_id ?? e.profile_id ?? 'unknown'}:${e.event_type}:${e.event_datetime ?? ''}`,
      type: e.event_type,
      occurredAt: e.event_datetime ? new Date(e.event_datetime) : new Date(),
      payload: raw,
      metrics: sandbox && !config.includeSandbox ? [] : mapEvent(e),
    };
    return [event];
  },
});

export default adapty;
