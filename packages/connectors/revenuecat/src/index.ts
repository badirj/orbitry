import {
  ConnectorAuthError,
  ConnectorError,
  defineConnector,
  safeEqual,
  utcDay,
  type MetricName,
  type MetricPoint,
  type Platform,
  type WebhookEvent,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

const API = 'https://api.revenuecat.com/v2';

const credentialsSchema = z.object({
  apiKey: z.string().min(10).describe('RevenueCat secret API key (v2), read-only scopes are enough'),
  projectId: z.string().min(1).describe('RevenueCat project id (proj...)'),
  webhookSecret: z
    .string()
    .min(16)
    .optional()
    .describe('Value you set as the Authorization header of the RevenueCat webhook'),
});

const configSchema = z.object({
  includeSandbox: z.boolean().default(false).describe('Count sandbox (test) purchases'),
});

/** Subset of the RevenueCat webhook event we use. */
const eventSchema = z.looseObject({
  id: z.string(),
  type: z.string(),
  event_timestamp_ms: z.number(),
  environment: z.string().optional(),
  period_type: z.string().nullish(),
  price: z.number().nullish(),
  store: z.string().nullish(),
  country_code: z.string().nullish(),
  is_trial_conversion: z.boolean().nullish(),
  cancel_reason: z.string().nullish(),
});
const webhookSchema = z.looseObject({ event: eventSchema });

type RcEvent = z.infer<typeof eventSchema>;

function platformOf(store: string | null | undefined): Platform {
  switch (store) {
    case 'APP_STORE':
    case 'MAC_APP_STORE':
      return 'ios';
    case 'PLAY_STORE':
      return 'android';
    case 'STRIPE':
    case 'RC_BILLING':
    case 'PADDLE':
      return 'web';
    default:
      return 'other';
  }
}

/** Translate one RevenueCat event into metric increments. Exported for tests. */
export function mapEvent(e: RcEvent): MetricPoint[] {
  const base = {
    date: utcDay(e.event_timestamp_ms),
    mode: 'increment' as const,
    platform: platformOf(e.store),
    country: (e.country_code ?? 'ZZ').toUpperCase(),
    source: 'revenuecat',
  };
  const out: MetricPoint[] = [];
  const add = (metric: MetricName, value: number) => {
    if (value !== 0 && Number.isFinite(value)) out.push({ ...base, metric, value });
  };
  const price = e.price ?? 0;

  switch (e.type) {
    case 'INITIAL_PURCHASE':
      if (e.period_type === 'TRIAL') {
        add('trials_started', 1);
      } else {
        add('new_subscriptions', 1);
        add('revenue', price);
      }
      break;
    case 'RENEWAL':
      add(e.is_trial_conversion ? 'trial_conversions' : 'renewals', 1);
      add('revenue', price);
      break;
    case 'NON_RENEWING_PURCHASE':
      add('purchases', 1);
      add('revenue', price);
      break;
    case 'PRODUCT_CHANGE':
      // Upgrades/downgrades carry the new price; revenue arrives with the next RENEWAL.
      break;
    case 'CANCELLATION':
      if (price < 0) {
        // Refunds are delivered as CANCELLATION with a negative price.
        add('refunds', 1);
        add('refund_amount', -price);
        add('revenue', price);
      } else {
        add('cancellations', 1);
      }
      break;
    case 'BILLING_ISSUE':
      add('billing_issues', 1);
      break;
    default:
      // UNCANCELLATION, EXPIRATION, TRANSFER, SUBSCRIPTION_PAUSED, TEST... stored but not counted.
      break;
  }
  return out;
}

interface OverviewResponse {
  metrics?: { id: string; value: number }[];
}

const OVERVIEW_MAP: Record<string, MetricName> = {
  mrr: 'mrr',
  active_subscriptions: 'active_subscriptions',
  active_trials: 'active_trials',
  revenue: 'revenue_28d',
  new_customers: 'new_customers_28d',
  active_users: 'active_users_28d',
};

async function fetchOverview(
  f: typeof fetch,
  creds: z.infer<typeof credentialsSchema>,
  signal?: AbortSignal,
): Promise<OverviewResponse> {
  const res = await f(`${API}/projects/${encodeURIComponent(creds.projectId)}/metrics/overview`, {
    headers: { Authorization: `Bearer ${creds.apiKey}`, Accept: 'application/json' },
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ConnectorError(`RevenueCat API ${res.status}: ${text.slice(0, 300)}`, res.status);
  }
  return (await res.json()) as OverviewResponse;
}

export const revenuecat = defineConnector({
  id: 'revenuecat',
  category: 'revenue',
  name: 'RevenueCat',
  description: 'Subscription revenue, trials and refunds from RevenueCat (webhooks) plus MRR and active subscription snapshots.',
  docsUrl: 'https://www.revenuecat.com/docs/integrations/webhooks',
  capabilities: ['read:metrics', 'webhooks'],
  scope: 'app',
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, fetch: f, signal }) {
    await fetchOverview(f, credentials, signal);
  },

  async sync({ credentials, fetch: f, signal }) {
    const body = await fetchOverview(f, credentials, signal);
    const date = utcDay(Date.now());
    const metrics: MetricPoint[] = [];
    for (const m of body.metrics ?? []) {
      const name = OVERVIEW_MAP[m.id];
      if (name && typeof m.value === 'number') {
        metrics.push({ date, metric: name, value: m.value, mode: 'set', source: 'revenuecat' });
      }
    }
    return { metrics };
  },

  async handleWebhook({ credentials, config, request, logger }) {
    if (credentials.webhookSecret) {
      const header = request.headers['authorization'] ?? '';
      const token = header.replace(/^Bearer\s+/i, '');
      if (!safeEqual(token, credentials.webhookSecret)) throw new ConnectorAuthError();
    }
    let parsed: z.infer<typeof webhookSchema>;
    try {
      parsed = webhookSchema.parse(JSON.parse(request.rawBody));
    } catch {
      throw new ConnectorError('Invalid RevenueCat webhook payload', 400);
    }
    const e = parsed.event;
    const sandbox = e.environment === 'SANDBOX';
    if (sandbox && !config.includeSandbox) {
      logger.info('Skipping sandbox RevenueCat event', { id: e.id, type: e.type });
    }
    const event: WebhookEvent = {
      externalId: e.id,
      type: e.type,
      occurredAt: new Date(e.event_timestamp_ms),
      payload: parsed,
      metrics: sandbox && !config.includeSandbox ? [] : mapEvent(e),
    };
    return [event];
  },
});

export default revenuecat;
