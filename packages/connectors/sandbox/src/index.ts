import { createHash, randomUUID } from 'node:crypto';
import { cents, defineConnector, eachDay, type CampaignRecord, type MetricPoint } from '@orbitry/connector-sdk';
import { z } from 'zod';

/** Deterministic 0..1 noise from a string: the same day always gets the same numbers. */
const noise = (s: string) => parseInt(createHash('sha256').update(s).digest('hex').slice(0, 8), 16) / 0xffffffff;

const CAMPAIGNS = [
  { id: 'sbx_c1', name: 'US iOS | Broad | Video', platform: 'ios', cpi: 2.1, budget: 120 },
  { id: 'sbx_c2', name: 'TR Android | Lookalike', platform: 'android', cpi: 0.6, budget: 60 },
  { id: 'sbx_c3', name: 'DE iOS | Retarget trials', platform: 'ios', cpi: 3.4, budget: 40 },
] as const;
const COUNTRIES = [['US', 0.42], ['TR', 0.23], ['DE', 0.14], ['GB', 0.12], ['BR', 0.09]] as const;

// Campaign state lives in memory per process: enough to watch pauses and budget changes take effect.
const state = new Map<string, { status: 'active' | 'paused'; budget: number }>();
const stateOf = (seed: string, c: (typeof CAMPAIGNS)[number]) => {
  const k = `${seed}:${c.id}`;
  if (!state.has(k)) state.set(k, { status: 'active', budget: c.budget });
  return state.get(k)!;
};

export function sandboxDay(seed: string, date: string, scale: number): MetricPoint[] {
  const out: MetricPoint[] = [];
  // Slow growth plus a weekly rhythm (weekends are better for consumer apps).
  const t = (Date.parse(date) - Date.parse('2026-01-01')) / 86_400_000;
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  const base = scale * (1 + t / 900) * (dow === 0 || dow === 6 ? 1.18 : 1);
  for (const c of CAMPAIGNS) {
    const st = stateOf(seed, c);
    if (st.status === 'paused') continue;
    const n = noise(`${seed}${date}${c.id}`);
    const spend = cents(st.budget * (0.85 + n * 0.15));
    const installs = Math.round((spend / c.cpi) * (0.8 + noise(`${seed}${date}${c.id}i`) * 0.4));
    const impressions = Math.round(spend * (90 + n * 40));
    const clicks = Math.round(impressions * (0.011 + noise(`${seed}${date}${c.id}k`) * 0.008));
    for (const [metric, value] of [['spend', spend], ['ad_installs', installs], ['impressions', impressions], ['clicks', clicks]] as const) {
      out.push({ date, metric, value, mode: 'set', platform: c.platform, campaignId: c.id });
    }
  }
  for (const [country, share] of COUNTRIES) {
    const n = noise(`${seed}${date}${country}`);
    const installs = Math.round(base * 260 * share * (0.85 + n * 0.3));
    const trials = Math.round(installs * (0.18 + n * 0.05));
    const subs = Math.round(trials * (0.32 + noise(`${seed}${date}${country}s`) * 0.1));
    const revenue = cents(subs * 9.99 + installs * 0.04);
    const points: [MetricPoint['metric'], number][] = [
      ['installs', installs],
      ['trials_started', trials],
      ['new_subscriptions', subs],
      ['revenue', revenue],
      ['active_users', Math.round(base * 5200 * share * (0.95 + n * 0.1))],
      ['new_users', Math.round(installs * 0.93)],
      ['sessions', Math.round(base * 9800 * share * (0.9 + n * 0.2))],
    ];
    for (const [metric, value] of points) out.push({ date, metric, value, mode: 'set', platform: 'all', country });
  }
  return out;
}

/**
 * Try Orbitry, demo it, or build against the API without a real platform. Everything is fake and
 * deterministic: same day, same numbers. Publishing succeeds instantly unless options ask otherwise.
 */
export const sandbox = defineConnector({
  id: 'sandbox',
  category: 'other',
  name: 'Sandbox',
  description: 'Realistic fake installs, revenue, ad campaigns and publishing. For trying Orbitry and testing integrations; never touches a real platform.',
  capabilities: ['read:metrics', 'read:campaigns', 'write:campaigns', 'publish:content'],
  scope: 'app',
  credentialsSchema: z.object({}),
  configSchema: z.object({
    seed: z.string().max(40).default('demo').describe('Different seeds give different (but stable) numbers'),
    scale: z.number().min(0.1).max(100).default(1).describe('1 is a small indie app; 10 a hit'),
  }),
  lookbackDays: 3,
  backfillDays: 60,

  async testConnection() {},

  async sync({ config, range }) {
    const metrics = eachDay(range).flatMap((d) => sandboxDay(config.seed, d, config.scale));
    const campaigns: CampaignRecord[] = CAMPAIGNS.map((c) => {
      const st = stateOf(config.seed, c);
      return { externalId: c.id, name: c.name, status: st.status, dailyBudget: st.budget, objective: 'APP_INSTALLS' };
    });
    return { metrics, campaigns };
  },

  campaignActions: {
    async setStatus({ config }, { campaignId, status }) {
      const c = CAMPAIGNS.find((x) => x.id === campaignId);
      if (!c) throw new Error(`Unknown sandbox campaign ${campaignId}`);
      stateOf(config.seed, c).status = status;
    },
    async setDailyBudget({ config }, { campaignId, dailyBudgetUsd }) {
      const c = CAMPAIGNS.find((x) => x.id === campaignId);
      if (!c) throw new Error(`Unknown sandbox campaign ${campaignId}`);
      stateOf(config.seed, c).budget = dailyBudgetUsd;
      return { dailyBudgetUsd, localAmount: dailyBudgetUsd, currency: 'USD' };
    },
  },

  publisher: {
    media: ['video', 'image', 'text'],
    optionsSchema: z.object({
      simulate: z.enum(['published', 'processing', 'failed']).default('published').describe('Outcome to simulate'),
    }),
    async publish(_ctx, input) {
      const simulate = (input.options.simulate as string | undefined) ?? 'published';
      if (simulate === 'failed') throw new Error('Sandbox: simulated platform error (options.simulate = failed)');
      const id = `sbx_${randomUUID()}`;
      return simulate === 'processing'
        ? { status: 'processing', externalId: id }
        : { status: 'published', externalId: id, url: `https://example.com/orbitry-sandbox/${id}` };
    },
    async checkStatus(_ctx, externalId) {
      return { status: 'published', externalId, url: `https://example.com/orbitry-sandbox/${externalId}` };
    },
  },
});
