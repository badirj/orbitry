import { ConnectorError, chunkRange, defineConnector, readError, toNumber, type MetricPoint } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  username: z.string().min(3).describe('Service account username (Organization settings > Service accounts)'),
  secret: z.string().min(8).describe('Service account secret, shown once when it is created'),
});

const configSchema = z.object({
  projectId: z.coerce.number().int().positive().describe('Project id: Project settings > Overview'),
  region: z.enum(['us', 'eu', 'in']).default('us').describe('Data residency of the project'),
  sessionEvent: z
    .string()
    .default('$ae_session')
    .describe('Event that marks an app session. Mixpanel mobile SDKs send $ae_session automatically'),
  newUserEvent: z.string().default('$ae_first_open').describe('Event sent on a first app open ($ae_first_open by default)'),
});
type Config = z.infer<typeof configSchema>;
type Credentials = z.infer<typeof credentialsSchema>;

const HOSTS = { us: 'mixpanel.com', eu: 'eu.mixpanel.com', in: 'in.mixpanel.com' } as const;

interface Segmentation {
  data?: { series?: string[]; values?: Record<string, Record<string, number>> };
}

async function segmentation(f: typeof fetch, c: Credentials, config: Config, event: string, type: 'general' | 'unique', from: string, to: string, signal?: AbortSignal) {
  const url = new URL(`https://${HOSTS[config.region]}/api/query/segmentation`);
  url.searchParams.set('project_id', String(config.projectId));
  url.searchParams.set('event', event);
  url.searchParams.set('from_date', from);
  url.searchParams.set('to_date', to);
  url.searchParams.set('unit', 'day');
  url.searchParams.set('type', type);
  const auth = Buffer.from(`${c.username}:${c.secret}`).toString('base64');
  const res = await f(url, { headers: { authorization: `Basic ${auth}`, accept: 'application/json' }, signal });
  if (res.status === 401) throw new ConnectorError('Mixpanel rejected the service account (401).', 401);
  if (res.status === 403) throw new ConnectorError('The service account has no access to this project (403).', 403);
  if (res.status === 429) throw new ConnectorError('Mixpanel query rate limit reached (60 per minute); the next sync will retry.', 429);
  if (!res.ok) throw await readError(res, 'Mixpanel');
  return (await res.json()) as Segmentation;
}

/** data.values[event][date] -> one point per day. Exported for tests. */
export function mapSeries(body: Segmentation, metric: MetricPoint['metric']): MetricPoint[] {
  const values = body.data?.values ?? {};
  const out: MetricPoint[] = [];
  for (const byDate of Object.values(values)) {
    for (const [date, v] of Object.entries(byDate)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) out.push({ date, metric, value: toNumber(v), mode: 'set', source: 'mixpanel' });
    }
  }
  return out;
}

export const mixpanel = defineConnector({
  id: 'mixpanel',
  category: 'analytics',
  name: 'Mixpanel',
  description: 'Daily active users, new users and sessions from the Mixpanel Query API.',
  docsUrl: 'https://docs.mixpanel.com/reference/segmentation-query',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 2,
  backfillDays: 30,
  minSyncIntervalMinutes: 60,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await segmentation(f, credentials, config, config.sessionEvent, 'general', day, day, signal);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const metrics: MetricPoint[] = [];
    for (const w of chunkRange(range, 60)) {
      metrics.push(...mapSeries(await segmentation(f, credentials, config, config.sessionEvent, 'unique', w.from, w.to, signal), 'active_users'));
      metrics.push(...mapSeries(await segmentation(f, credentials, config, config.sessionEvent, 'general', w.from, w.to, signal), 'sessions'));
      metrics.push(...mapSeries(await segmentation(f, credentials, config, config.newUserEvent, 'general', w.from, w.to, signal), 'new_users'));
    }
    logger.info('mixpanel sync', { points: metrics.length });
    return { metrics };
  },
});

export default mixpanel;
