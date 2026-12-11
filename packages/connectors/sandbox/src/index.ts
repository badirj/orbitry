import { createHash, randomUUID } from 'node:crypto';
import { cents, defineConnector, eachDay, type AdRecord, type CampaignRecord, type CommentRecord, type LibraryAd, type MetricPoint, type PostInsight } from '@orbitry/connector-sdk';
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

const FANS = ['maya.codes', 'streakqueen', 'dev_onur', 'lena.habits', 'tomasz_k', 'aylin.runs', 'jules', 'noah_builds'];
const LINES = [
  'This is exactly what I needed, downloading now!',
  'Does it work offline?',
  'How is this different from the other habit apps?',
  'Love the new widgets! Any plans for Apple Watch?',
  'The streak freeze saved me this week, honestly',
  'Is there an Android version?',
  'Lost my streak after the update, can you help?',
  'Price is a bit high for students. Any discount?',
  'Been using it for 3 months, best app I have.',
  'Can I export my data?',
];

/** Sandbox posts age with the clock: counters grow over the first days, then flatten. Stable per post and hour. */
export function sandboxInsight(externalId: string, now = Date.now()): PostInsight {
  const created = Number(externalId.split('_')[2] ?? 0) || now - 86_400_000;
  const hours = Math.max(1, (now - created) / 3_600_000);
  const potential = 800 + noise(externalId) * 24_000;
  const views = Math.round(potential * (1 - Math.exp(-hours / 30)));
  const likeRate = 0.04 + noise(externalId + 'l') * 0.06;
  return {
    externalId,
    views,
    reach: Math.round(views * 0.82),
    likes: Math.round(views * likeRate),
    comments: Math.round(views * likeRate * 0.08),
    shares: Math.round(views * likeRate * 0.15),
    saves: Math.round(views * likeRate * 0.2),
    watchTimeSeconds: Math.round(views * (6 + noise(externalId + 'w') * 9)),
  };
}

const replies = new Map<string, CommentRecord[]>();

export function sandboxComments(postExternalId: string, now = Date.now()): CommentRecord[] {
  const created = Number(postExternalId.split('_')[2] ?? 0) || now - 86_400_000;
  const n = 3 + Math.floor(noise(postExternalId + 'c') * 4);
  // Steps coprime with the pool sizes: no repeated line or author on one post.
  const fan = Math.floor(noise(postExternalId + 'a') * FANS.length);
  const line = Math.floor(noise(postExternalId + 't') * LINES.length);
  const out: CommentRecord[] = [];
  for (let i = 0; i < n; i++) {
    const at = created + (i + 1) * 37 * 60_000;
    if (at > now) break;
    out.push({
      externalId: `${postExternalId}_cm${i}`,
      author: FANS[(fan + i * 3) % FANS.length] ?? null,
      text: LINES[(line + i * 3) % LINES.length] ?? '',
      likeCount: Math.floor(noise(`${postExternalId}k${i}`) * 40),
      createdAt: new Date(at).toISOString(),
    });
  }
  return [...out, ...(replies.get(postExternalId) ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const HOOKS = [
  'Stop scrolling. This app replaced 4 others on my phone.',
  'I tried {name} for 30 days. Here is what changed.',
  'POV: your mornings finally have a system',
  'The app therapists keep recommending',
  'Why does nobody talk about this feature?',
  '{name} just hit #1 in its category. Free for 7 days.',
  'Rate this setup from 1 to 10',
  'Me before {name} vs. me after',
  'Things I wish I knew before downloading {name}',
  '3 reasons people switch to {name}',
  'Your phone can do THIS? (no subscription needed to try)',
  'Day 1 vs Day 100. Same person, different habits.',
];
const CTAS = ['Install now', 'Try it free', 'Download', 'Start free trial', 'Get it on the App Store'];
const PLATFORM_SETS = [['facebook', 'instagram'], ['instagram'], ['facebook', 'instagram', 'audience_network'], ['tiktok']];

/** Fake public ads for an advertiser: some long-running "winners", some fresh tests, some stopped. Stable per name. */
export function sandboxLibraryAds(term: string, now = Date.now()): LibraryAd[] {
  const name = term.trim().replace(/w/g, (c) => c.toUpperCase());
  const n = 6 + Math.floor(noise(term + 'n') * 9);
  const out: LibraryAd[] = [];
  for (let i = 0; i < n; i++) {
    const k = `${term}:${i}`;
    const ageDays = Math.floor(2 + noise(k + 'age') ** 1.6 * 160);
    const started = now - ageDays * 86_400_000;
    const stopped = noise(k + 'stop') < 0.3 ? started + Math.floor(noise(k + 'len') * ageDays) * 86_400_000 : null;
    const platforms = PLATFORM_SETS[Math.floor(noise(k + 'p') * PLATFORM_SETS.length)]!;
    out.push({
      externalId: `sbxad_${createHash('sha256').update(k).digest('hex').slice(0, 12)}`,
      advertiserId: `sbxpage_${createHash('sha256').update(term).digest('hex').slice(0, 8)}`,
      advertiserName: name,
      body: HOOKS[(Math.floor(noise(term + 'h') * HOOKS.length) + i * 5) % HOOKS.length]!.replaceAll('{name}', name),
      title: CTAS[Math.floor(noise(k + 'cta') * CTAS.length)]!,
      snapshotUrl: `https://example.com/orbitry-sandbox/ads/${encodeURIComponent(k)}`,
      videoUrls: [],
      imageUrls: [],
      platforms,
      languages: ['en'],
      startedAt: new Date(started).toISOString(),
      stoppedAt: stopped ? new Date(stopped).toISOString() : null,
      active: !stopped,
      reach: Math.round((ageDays + 3) * (800 + noise(k + 'r') * 9000)),
    });
  }
  return out;
}

const adState = new Map<string, 'active' | 'paused'>();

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
  capabilities: ['read:metrics', 'read:campaigns', 'write:campaigns', 'publish:content', 'read:insights', 'read:comments', 'read:ad_library'],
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

  adLibrary: {
    async search(_ctx, input) {
      const term = input.terms ?? input.advertiserIds?.[0] ?? '';
      if (!term) return [];
      let ads = sandboxLibraryAds(term);
      if (input.activeOnly) ads = ads.filter((a) => a.active);
      if (input.since) ads = ads.filter((a) => !a.stoppedAt || a.stoppedAt >= input.since!);
      return ads.slice(0, input.limit ?? 100);
    },
  },

  campaignActions: {
    async listAds({ config }, { campaignId, since, until }) {
      const days = eachDay({ from: since, to: until });
      const out: AdRecord[] = [];
      for (const c of CAMPAIGNS) {
        if (campaignId && campaignId !== c.id) continue;
        const camp = stateOf(config.seed, c);
        for (let i = 0; i < 3; i++) {
          const id = `${c.id}_ad${i}`;
          const status = adState.get(`${config.seed}:${id}`) ?? 'active';
          const quality = 0.55 + noise(`${config.seed}${id}q`) * 0.9;
          let spend = 0;
          let impressions = 0;
          let clicks = 0;
          let installs = 0;
          if (camp.status === 'active' && status === 'active') {
            for (const d of days) {
              const s = (camp.budget / 3) * (0.8 + noise(`${config.seed}${d}${id}`) * 0.4);
              spend += s;
              impressions += Math.round(s * 110);
              clicks += Math.round(s * 110 * 0.014 * quality);
              installs += Math.round((s / c.cpi) * quality);
            }
          }
          out.push({
            externalId: id,
            name: `${c.name.split(' |')[0]} · ${['UGC hook', 'Feature demo', 'Testimonial'][i]}`,
            campaignId: c.id,
            adsetId: `${c.id}_set`,
            status: camp.status === 'paused' ? 'paused' : status,
            body: HOOKS[(i * 4 + c.id.length) % HOOKS.length]!.replaceAll('{name}', 'Habits'),
            title: CTAS[i % CTAS.length]!,
            thumbnailUrl: null,
            spend: cents(spend),
            impressions,
            clicks,
            installs,
          });
        }
      }
      return out;
    },
    async setAdStatus({ config }, { adId, status }) {
      adState.set(`${config.seed}:${adId}`, status);
    },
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
      // The creation time is part of the id, so insights and comments can age realistically.
      const id = `sbx_${randomUUID().slice(0, 8)}_${Date.now()}`;
      return simulate === 'processing'
        ? { status: 'processing', externalId: id }
        : { status: 'published', externalId: id, url: `https://example.com/orbitry-sandbox/${id}` };
    },
    async checkStatus(_ctx, externalId) {
      return { status: 'published', externalId, url: `https://example.com/orbitry-sandbox/${externalId}` };
    },
    async insights(_ctx, ids) {
      return ids.map((id) => sandboxInsight(id));
    },
    comments: {
      maxReplyLength: 2200,
      async list(_ctx, { postExternalId, since }) {
        const all = sandboxComments(postExternalId);
        return since ? all.filter((c) => c.createdAt > since) : all;
      },
      async reply(_ctx, { postExternalId, commentId, text }) {
        const externalId = `${commentId}_r${Date.now()}`;
        const list = replies.get(postExternalId) ?? [];
        list.push({ externalId, parentExternalId: commentId, author: 'you', text, createdAt: new Date().toISOString(), mine: true });
        replies.set(postExternalId, list);
        return { externalId };
      },
    },
  },
});
