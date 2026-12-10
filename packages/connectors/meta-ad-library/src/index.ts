import { ConnectorError, defineConnector, type ActionContext, type LibraryAd } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  accessToken: z
    .string()
    .min(20)
    .describe('User access token of an account that confirmed its identity for the Ad Library API (facebook.com/ads/library/api)'),
});

/** Commercial ads are only disclosed when they reached the EU, so the default asks the biggest EU markets. */
export const EU_DEFAULT = ['DE', 'FR', 'IT', 'ES', 'NL', 'PL', 'SE'];

const configSchema = z.object({
  apiVersion: z.string().regex(/^v\d+\.\d+$/).default('v27.0'),
});

type C = z.infer<typeof credentialsSchema>;
type K = z.infer<typeof configSchema>;

const FIELDS = [
  'id',
  'page_id',
  'page_name',
  'ad_creation_time',
  'ad_delivery_start_time',
  'ad_delivery_stop_time',
  'ad_snapshot_url',
  'ad_creative_bodies',
  'ad_creative_link_titles',
  'ad_creative_link_descriptions',
  'publisher_platforms',
  'languages',
  'eu_total_reach',
].join(',');

export interface ArchivedAd {
  id: string;
  page_id?: string;
  page_name?: string;
  ad_creation_time?: string;
  ad_delivery_start_time?: string;
  ad_delivery_stop_time?: string;
  ad_snapshot_url?: string;
  ad_creative_bodies?: string[];
  ad_creative_link_titles?: string[];
  ad_creative_link_descriptions?: string[];
  publisher_platforms?: string[];
  languages?: string[];
  eu_total_reach?: number;
}

const iso = (s?: string) => (s ? new Date(s.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')).toISOString() : null);

/** Pure mapping, exported for tests. The snapshot URL embeds the caller's token: strip it, the dashboard links to the public page instead. */
export function mapArchivedAd(a: ArchivedAd): LibraryAd {
  const stopped = iso(a.ad_delivery_stop_time);
  return {
    externalId: a.id,
    advertiserId: a.page_id ?? null,
    advertiserName: a.page_name ?? null,
    body: a.ad_creative_bodies?.[0] ?? null,
    title: a.ad_creative_link_titles?.[0] ?? null,
    description: a.ad_creative_link_descriptions?.[0] ?? null,
    snapshotUrl: `https://www.facebook.com/ads/library/?id=${encodeURIComponent(a.id)}`,
    platforms: (a.publisher_platforms ?? []).map((p) => p.toLowerCase()),
    languages: a.languages ?? [],
    startedAt: iso(a.ad_delivery_start_time ?? a.ad_creation_time),
    stoppedAt: stopped,
    active: !stopped || Date.parse(stopped) > Date.now(),
    reach: typeof a.eu_total_reach === 'number' ? a.eu_total_reach : null,
  };
}

async function get<T>(ctx: ActionContext<C, K>, url: URL): Promise<T> {
  const res = await ctx.fetch(url, { headers: { Authorization: `Bearer ${ctx.credentials.accessToken}` }, signal: ctx.signal });
  const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string; code?: number } }) | null;
  if (!res.ok || body?.error) {
    const e = body?.error;
    const hint = e?.code === 10 || e?.code === 2332002 ? ' (confirm your identity and accept the Ad Library API terms at facebook.com/ads/library/api)' : '';
    throw new ConnectorError(`Meta Ad Library: ${e?.message ?? `HTTP ${res.status}`}${hint}`, res.status === 200 ? 400 : res.status);
  }
  return body as T;
}

export const metaAdLibrary = defineConnector({
  id: 'meta-ad-library',
  category: 'ads',
  name: 'Meta Ad Library',
  description: "See competitors' Facebook and Instagram ads: copy, start date, how long they run, EU reach. Covers ads shown in the EU or UK.",
  docsUrl: 'https://www.facebook.com/ads/library/api',
  capabilities: ['read:ad_library'],
  scope: 'workspace',
  credentialsSchema,
  configSchema,

  async testConnection(ctx) {
    const url = new URL(`https://graph.facebook.com/${ctx.config.apiVersion}/ads_archive`);
    url.searchParams.set('search_terms', 'app');
    url.searchParams.set('ad_reached_countries', JSON.stringify(['DE']));
    url.searchParams.set('ad_type', 'ALL');
    url.searchParams.set('fields', 'id');
    url.searchParams.set('limit', '1');
    await get(ctx as ActionContext<C, K>, url);
  },

  adLibrary: {
    async search(ctx, input) {
      const limit = Math.min(input.limit ?? 100, 500);
      const url = new URL(`https://graph.facebook.com/${ctx.config.apiVersion}/ads_archive`);
      if (input.terms) url.searchParams.set('search_terms', input.terms.slice(0, 100));
      if (input.advertiserIds?.length) url.searchParams.set('search_page_ids', JSON.stringify(input.advertiserIds.slice(0, 10)));
      if (!input.terms && !input.advertiserIds?.length) throw new ConnectorError('Give search terms or page ids', 400);
      url.searchParams.set('ad_reached_countries', JSON.stringify(input.countries.length ? input.countries : EU_DEFAULT));
      url.searchParams.set('ad_type', 'ALL');
      url.searchParams.set('ad_active_status', input.activeOnly ? 'ACTIVE' : 'ALL');
      if (input.since) url.searchParams.set('ad_delivery_date_min', input.since.slice(0, 10));
      url.searchParams.set('fields', FIELDS);
      url.searchParams.set('limit', String(Math.min(limit, 100)));
      const out: LibraryAd[] = [];
      let next: URL | null = url;
      while (next && out.length < limit) {
        const page: { data?: ArchivedAd[]; paging?: { next?: string } } = await get(ctx, next);
        if (!page.data?.length) break;
        out.push(...page.data.map(mapArchivedAd));
        // Paging links carry the token in the query: keep it in the header only.
        if (page.paging?.next) {
          next = new URL(page.paging.next);
          next.searchParams.delete('access_token');
        } else next = null;
      }
      return out.slice(0, limit);
    },
  },
});

export default metaAdLibrary;
