import { ConnectorError, defineConnector, type ActionContext, type LibraryAd } from '@orbitry/connector-sdk';
import { z } from 'zod';

const API = 'https://open.tiktokapis.com/v2';

const credentialsSchema = z.object({
  clientKey: z.string().min(5).describe('Client key of your approved Commercial Content API research client'),
  clientSecret: z.string().min(5),
});

const configSchema = z.object({});

type C = z.infer<typeof credentialsSchema>;
type K = z.infer<typeof configSchema>;

const FIELDS = 'ad.id,ad.first_shown_date,ad.last_shown_date,ad.status,ad.videos,ad.image_urls,ad.reach,advertiser.business_id,advertiser.business_name';

export interface AdDto {
  ad: {
    id: number | string;
    first_shown_date?: string;
    last_shown_date?: string;
    status?: string;
    videos?: { url: string }[];
    image_urls?: string[];
    reach?: { unique_users_seen?: string };
  };
  advertiser?: { business_id?: number | string; business_name?: string };
}

const day = (s?: string) => (s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00.000Z` : null);
const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');

/** "11K" -> 11000; "100K+" -> 100000; ranges keep the lower bound. */
export function parseReach(s?: string): number | null {
  const m = s?.match(/([\d.]+)\s*([KM]?)/i);
  if (!m) return null;
  return Math.round(Number(m[1]) * (m[2]?.toUpperCase() === 'M' ? 1e6 : m[2]?.toUpperCase() === 'K' ? 1e3 : 1));
}

export function mapAd(d: AdDto): LibraryAd {
  const active = d.ad.status ? d.ad.status.toLowerCase() === 'active' : true;
  return {
    externalId: String(d.ad.id),
    advertiserId: d.advertiser?.business_id != null ? String(d.advertiser.business_id) : null,
    advertiserName: d.advertiser?.business_name ?? null,
    snapshotUrl: `https://library.tiktok.com/ads/detail/?ad_id=${encodeURIComponent(String(d.ad.id))}`,
    videoUrls: (d.ad.videos ?? []).map((v) => v.url).filter(Boolean),
    imageUrls: d.ad.image_urls ?? [],
    platforms: ['tiktok'],
    startedAt: day(d.ad.first_shown_date),
    stoppedAt: active ? null : day(d.ad.last_shown_date),
    active,
    reach: parseReach(d.ad.reach?.unique_users_seen),
  };
}

async function clientToken(ctx: ActionContext<C, K>) {
  const res = await ctx.fetch(`${API}/oauth/token/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: ctx.credentials.clientKey, client_secret: ctx.credentials.clientSecret, grant_type: 'client_credentials' }),
    signal: ctx.signal,
  });
  const body = (await res.json().catch(() => null)) as { access_token?: string; error_description?: string; error?: string } | null;
  if (!res.ok || !body?.access_token) throw new ConnectorError(`TikTok: ${body?.error_description ?? body?.error ?? `HTTP ${res.status}`}`, res.status === 200 ? 401 : res.status);
  return body.access_token;
}

export const tiktokAdLibrary = defineConnector({
  id: 'tiktok-ad-library',
  category: 'ads',
  name: 'TikTok Ad Library',
  description: "See competitors' TikTok ads (videos, first and last shown, reach) from TikTok's Commercial Content Library. Covers ads shown in the EEA, Switzerland and the UK. Needs an approved research client.",
  docsUrl: 'https://developers.tiktok.com/products/commercial-content-api',
  capabilities: ['read:ad_library'],
  scope: 'workspace',
  credentialsSchema,
  configSchema,

  async testConnection(ctx) {
    await clientToken(ctx as unknown as ActionContext<C, K>);
  },

  adLibrary: {
    /** Keyword search on advertiser or ad text, 10 ads per call, at most a year back. */
    async search(ctx, input) {
      if (!input.terms) return [];
      const token = await clientToken(ctx);
      const limit = Math.min(input.limit ?? 50, 200);
      const yearAgo = new Date(Date.now() - 364 * 86_400_000);
      const since = input.since && Date.parse(input.since) > yearAgo.getTime() ? new Date(input.since) : yearAgo;
      const filters: Record<string, unknown> = { ad_published_date_range: { min: ymd(since), max: ymd(new Date()) } };
      if (input.countries[0]) filters.country_code = input.countries[0];
      if (input.activeOnly) filters.ad_status = 'ACTIVE';
      const out: LibraryAd[] = [];
      let searchId: string | undefined;
      for (let i = 0; i < Math.ceil(limit / 10); i++) {
        const res = await ctx.fetch(`${API}/research/adlib/ad/query/?fields=${FIELDS}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ filters, search_term: input.terms.slice(0, 50), search_type: 'fuzzy_phrase', max_count: 10, ...(searchId ? { search_id: searchId } : {}) }),
          signal: ctx.signal,
        });
        const body = (await res.json().catch(() => null)) as { data?: { ads?: AdDto[]; has_more?: boolean | string; search_id?: string }; error?: { code?: string; message?: string } } | null;
        if (!res.ok || (body?.error?.code && body.error.code !== 'ok')) throw new ConnectorError(`TikTok: ${body?.error?.code ?? `HTTP ${res.status}`}: ${body?.error?.message ?? ''}`, res.ok ? 400 : res.status);
        out.push(...(body?.data?.ads ?? []).map(mapAd));
        const more = body?.data?.has_more === true || body?.data?.has_more === 'true';
        if (!more || !body?.data?.search_id) break;
        searchId = body.data.search_id;
      }
      return out.slice(0, limit);
    },
  },
});

export default tiktokAdLibrary;
