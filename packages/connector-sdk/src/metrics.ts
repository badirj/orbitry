/**
 * Canonical metric catalogue. Every connector writes into these names so that
 * numbers from different platforms land in the same columns.
 *
 * - `flow` metrics are additive per day (spend, installs, revenue...).
 * - `gauge` metrics are point-in-time snapshots (MRR, active subscriptions...).
 *   When a query collapses dates, gauges take the latest value instead of a sum.
 */
export type MetricKind = 'flow' | 'gauge';
export type MetricUnit = 'count' | 'usd' | 'ratio';

export interface MetricDef {
  name: string;
  kind: MetricKind;
  unit: MetricUnit;
  description: string;
}

const def = (name: string, kind: MetricKind, unit: MetricUnit, description: string): MetricDef => ({
  name,
  kind,
  unit,
  description,
});

export const METRICS = {
  // Acquisition (ad networks, stores)
  spend: def('spend', 'flow', 'usd', 'Ad spend'),
  impressions: def('impressions', 'flow', 'count', 'Ad impressions'),
  clicks: def('clicks', 'flow', 'count', 'Ad clicks / taps'),
  // Three install counts that must never be added together:
  installs: def('installs', 'flow', 'count', 'First-time installs reported by the stores (the total)'),
  ad_installs: def('ad_installs', 'flow', 'count', 'Installs an ad network attributes to its own campaigns (self-reported)'),
  attributed_installs: def('attributed_installs', 'flow', 'count', 'Installs attributed by an MMP, per media source'),
  skan_installs: def('skan_installs', 'flow', 'count', 'Verified, winning first SKAdNetwork postbacks (iOS installs from ad networks, delayed by Apple)'),
  redownloads: def('redownloads', 'flow', 'count', 'Store re-downloads by existing users'),
  uninstalls: def('uninstalls', 'flow', 'count', 'Uninstalls reported by the store'),
  product_page_views: def('product_page_views', 'flow', 'count', 'Store product page views'),

  // Monetization (RevenueCat, Adapty, stores)
  trials_started: def('trials_started', 'flow', 'count', 'Free trials started'),
  trial_conversions: def('trial_conversions', 'flow', 'count', 'Trials converted to paid'),
  new_subscriptions: def('new_subscriptions', 'flow', 'count', 'Paid subscriptions started without a trial'),
  renewals: def('renewals', 'flow', 'count', 'Subscription renewals'),
  purchases: def('purchases', 'flow', 'count', 'One-time / non-renewing purchases'),
  cancellations: def('cancellations', 'flow', 'count', 'Auto-renew turned off'),
  billing_issues: def('billing_issues', 'flow', 'count', 'Billing problems detected'),
  refunds: def('refunds', 'flow', 'count', 'Refunded transactions'),
  revenue: def('revenue', 'flow', 'usd', 'Gross revenue in USD, net of refunds'),
  refund_amount: def('refund_amount', 'flow', 'usd', 'Refunded amount in USD'),

  // Ad monetization (AppLovin MAX, AdMob): money the app earns by showing ads
  ad_revenue: def('ad_revenue', 'flow', 'usd', 'Estimated ad revenue earned by the app, in USD'),
  ad_impressions: def('ad_impressions', 'flow', 'count', 'Ads shown inside the app (not ads bought)'),

  // Snapshots
  mrr: def('mrr', 'gauge', 'usd', 'Monthly recurring revenue'),
  active_subscriptions: def('active_subscriptions', 'gauge', 'count', 'Active paid subscriptions'),
  active_trials: def('active_trials', 'gauge', 'count', 'Active free trials'),
  revenue_28d: def('revenue_28d', 'gauge', 'usd', 'Trailing 28-day revenue as reported by the source'),
  new_customers_28d: def('new_customers_28d', 'gauge', 'count', 'Trailing 28-day new customers'),
  active_users: def('active_users', 'gauge', 'count', 'Daily active users (collapsing dates keeps the latest day; sum across platforms/countries)'),
  new_users: def('new_users', 'flow', 'count', 'First-time users seen by product analytics (not store installs)'),
  sessions: def('sessions', 'flow', 'count', 'App sessions'),
  active_users_28d: def('active_users_28d', 'gauge', 'count', 'Trailing 28-day active users'),
} as const satisfies Record<string, MetricDef>;

export type MetricName = keyof typeof METRICS;

export function isMetricName(name: string): name is MetricName {
  return Object.hasOwn(METRICS, name);
}

export function metricKind(name: string): MetricKind {
  return isMetricName(name) ? METRICS[name].kind : 'flow';
}

export type Platform = 'ios' | 'android' | 'web' | 'other' | 'all';

/**
 * One number for one day. Dimensions default to "all": platform `all`,
 * country `ZZ` (unknown/all), source and campaign empty.
 */
export interface MetricPoint {
  /** UTC day, YYYY-MM-DD */
  date: string;
  metric: MetricName;
  value: number;
  /** `increment` adds to the stored value (webhooks), `set` overwrites it (syncs, snapshots). */
  mode: 'set' | 'increment';
  platform?: Platform;
  /** ISO-3166 alpha-2, upper case. */
  country?: string;
  /** Where the number comes from, e.g. `revenuecat`, `meta-ads`. Defaults to the connector id. */
  source?: string;
  campaignId?: string;
}

export function utcDay(input: Date | number): string {
  return new Date(input).toISOString().slice(0, 10);
}
