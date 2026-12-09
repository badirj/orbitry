import { ConnectorError, defineConnector, readError, toNumber, type MetricPoint } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  personalApiKey: z.string().min(10).describe('PostHog personal API key with project:read and query:read'),
});

const configSchema = z.object({
  host: z
    .url()
    .default('https://us.posthog.com')
    .transform((v) => v.replace(/\/+$/, ''))
    .describe('https://us.posthog.com, https://eu.posthog.com or your self-hosted URL'),
  projectId: z.string().regex(/^\d+$/).describe('Project id (Project settings)'),
  /** Optional HogQL filter, e.g. properties.$app_name = 'Habits', when one project holds several apps. */
  eventFilter: z.string().max(500).optional().describe("Optional HogQL condition to narrow events to this app, e.g. properties.$app_namespace = 'com.example.habits'"),
});

/** HogQL: daily actives and sessions per platform (from $os) and country (GeoIP). */
export function buildQuery(from: string, to: string, filter?: string) {
  const extra = filter ? ` AND (${filter})` : '';
  return `SELECT toDate(timestamp) AS day,
  multiIf(properties.$os = 'iOS', 'ios', properties.$os = 'Android', 'android', 'all') AS platform,
  coalesce(properties.$geoip_country_code, 'ZZ') AS country,
  count(DISTINCT person_id) AS active_users,
  count(DISTINCT properties.$session_id) AS sessions
FROM events
WHERE timestamp >= toDateTime('${from} 00:00:00') AND timestamp < toDateTime('${to} 00:00:00') + INTERVAL 1 DAY${extra}
GROUP BY day, platform, country
ORDER BY day
LIMIT 50000`;
}

export function mapHogqlResults(results: unknown[][]): MetricPoint[] {
  const out: MetricPoint[] = [];
  for (const [day, platform, country, active, sessions] of results) {
    const date = String(day).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const base = {
      date,
      mode: 'set' as const,
      platform: (['ios', 'android'].includes(String(platform)) ? platform : 'all') as MetricPoint['platform'],
      country: /^[A-Z]{2}$/i.test(String(country)) ? String(country).toUpperCase() : 'ZZ',
      source: 'posthog',
    };
    out.push({ ...base, metric: 'active_users', value: toNumber(active as string) });
    if (toNumber(sessions as string) > 0) out.push({ ...base, metric: 'sessions', value: toNumber(sessions as string) });
  }
  return out;
}

export const posthog = defineConnector({
  id: 'posthog',
  category: 'analytics',
  name: 'PostHog',
  description: 'Daily active users and sessions per platform and country, via HogQL.',
  docsUrl: 'https://posthog.com/docs/api/queries',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 2,
  backfillDays: 30,
  minSyncIntervalMinutes: 60,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const res = await f(`${config.host}/api/projects/${config.projectId}/`, { headers: { Authorization: `Bearer ${credentials.personalApiKey}` }, signal });
    if (res.status === 401 || res.status === 403) throw new ConnectorError(`PostHog rejected the key for project ${config.projectId} (${res.status})`, res.status);
    if (!res.ok) throw await readError(res, 'PostHog');
  },

  async sync({ credentials, config, range, fetch: f, signal }) {
    const res = await f(`${config.host}/api/projects/${config.projectId}/query/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${credentials.personalApiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: { kind: 'HogQLQuery', query: buildQuery(range.from, range.to, config.eventFilter) } }),
      signal,
    });
    if (!res.ok) throw await readError(res, 'PostHog query');
    const body = (await res.json()) as { results?: unknown[][] };
    return { metrics: mapHogqlResults(body.results ?? []) };
  },
});

export default posthog;
