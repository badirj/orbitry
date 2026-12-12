import type { LibraryAd } from '@orbitry/connector-sdk';
import { tables } from '@orbitry/db';
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { badRequest, notFound } from '../errors';
import { newId } from '../ids';
import { loadConnection } from './actions';
import { auditService } from './audit';
import { assertWithinPlan } from '../plans';

/** Ad libraries change slowly and rate-limit hard: twice a day is plenty. */
const SCAN_EVERY_MS = 12 * 60 * 60_000;
/** An ad that keeps running this long is very likely profitable: the classic "winner" signal. */
export const WINNER_DAYS = 30;
const DAY = 86_400_000;

const country = z.string().trim().regex(/^[A-Za-z]{2}$/).transform((s) => s.toUpperCase());

const competitorInput = z.object({
  name: z.string().trim().min(1).max(120),
  appId: z.string().nullish(),
  iconUrl: z.string().url().max(1000).nullish(),
  storeUrl: z.string().url().max(1000).nullish(),
  iosAppStoreId: z.string().regex(/^\d{3,15}$/).nullish(),
  sellerName: z.string().trim().max(200).nullish(),
  category: z.string().trim().max(80).nullish(),
  searchTerms: z.array(z.string().trim().min(2).max(100)).max(5).optional(),
  advertiserIds: z.array(z.string().trim().regex(/^[\w-]{3,40}$/)).max(10).default([]),
  countries: z.array(country).max(10).default([]),
});

const competitorPatch = competitorInput.partial();

const adsInput = z.object({
  competitorId: z.string().optional(),
  appId: z.string().optional(),
  status: z.enum(['active', 'inactive', 'all']).default('all'),
  source: z.string().optional(),
  platform: z.string().optional(),
  q: z.string().trim().max(100).optional(),
  saved: z.boolean().optional(),
  winners: z.boolean().optional(),
  sort: z.enum(['longest', 'newest', 'reach']).default('longest'),
  limit: z.number().int().min(1).max(200).default(60),
  offset: z.number().int().min(0).default(0),
});

export interface StoreApp {
  iosAppStoreId: string;
  name: string;
  sellerName: string | null;
  iconUrl: string | null;
  storeUrl: string | null;
  category: string | null;
  rating: number | null;
  ratingCount: number | null;
  price: string | null;
}

/** An app on Google Play, read from its public store page. */
export interface PlayApp {
  androidPackage: string;
  name: string;
  sellerName: string | null;
  iconUrl: string | null;
  storeUrl: string;
  category: string | null;
  rating: number | null;
  ratingCount: number | null;
}

const PACKAGE = /^[a-zA-Z][\w]*(\.[a-zA-Z0-9_]+)+$/;

/** "com.x.y", or a Play URL with ?id=com.x.y. Returns null for a plain search term. */
export function playPackageOf(q: string): string | null {
  const t = q.trim();
  const fromUrl = /[?&]id=([a-zA-Z0-9._]+)/.exec(t)?.[1];
  if (fromUrl && PACKAGE.test(fromUrl)) return fromUrl;
  return PACKAGE.test(t) ? t : null;
}

/** Read name, icon, developer and rating from the JSON-LD block of a Play store page. */
export function parsePlayPage(html: string, androidPackage: string): PlayApp | null {
  for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const d = JSON.parse(m[1]!) as { '@type'?: string; name?: string; image?: string; applicationCategory?: string; author?: { name?: string }; aggregateRating?: { ratingValue?: string; ratingCount?: string } };
      if (d['@type'] !== 'SoftwareApplication' || !d.name) continue;
      const rating = d.aggregateRating?.ratingValue ? Math.round(Number(d.aggregateRating.ratingValue) * 10) / 10 : null;
      return {
        androidPackage,
        name: d.name,
        sellerName: d.author?.name ?? null,
        iconUrl: d.image ? `${d.image}=s256` : null,
        storeUrl: `https://play.google.com/store/apps/details?id=${androidPackage}`,
        category: d.applicationCategory ? d.applicationCategory.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : null,
        rating,
        ratingCount: d.aggregateRating?.ratingCount ? Number(d.aggregateRating.ratingCount) : null,
      };
    } catch {}
  }
  return null;
}

interface ItunesResult {
  trackId?: number;
  trackName?: string;
  sellerName?: string;
  artistName?: string;
  artworkUrl512?: string;
  artworkUrl100?: string;
  trackViewUrl?: string;
  primaryGenreName?: string;
  averageUserRating?: number;
  userRatingCount?: number;
  formattedPrice?: string;
}

export function mapItunes(r: ItunesResult): StoreApp | null {
  if (!r.trackId || !r.trackName) return null;
  return {
    iosAppStoreId: String(r.trackId),
    name: r.trackName,
    sellerName: r.sellerName ?? r.artistName ?? null,
    iconUrl: r.artworkUrl512 ?? r.artworkUrl100 ?? null,
    storeUrl: r.trackViewUrl?.split('?')[0] ?? null,
    category: r.primaryGenreName ?? null,
    rating: typeof r.averageUserRating === 'number' ? Math.round(r.averageUserRating * 10) / 10 : null,
    ratingCount: r.userRatingCount ?? null,
    price: r.formattedPrice ?? null,
  };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\b(inc|llc|ltd|gmbh|limited|corp|co|app|apps|the)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Keyword search in ad libraries returns any ad mentioning the word. Keep an ad only when its advertiser
 * looks like the competitor (name, seller or a search term), unless the competitor is tracked by page id.
 */
export function advertiserMatches(ad: Pick<LibraryAd, 'advertiserName' | 'advertiserId'>, c: { name: string; sellerName?: string | null; searchTerms: string[]; advertiserIds: string[] }) {
  if (ad.advertiserId && c.advertiserIds.includes(ad.advertiserId)) return true;
  const who = norm(ad.advertiserName ?? '');
  if (!who) return false;
  const names = [c.name, c.sellerName ?? '', ...c.searchTerms].map(norm).filter((n) => n.length >= 3);
  return names.some((n) => who.includes(n) || (who.length >= 4 && n.includes(who)));
}

export const daysRunning = (a: { startedAt: Date | null; stoppedAt: Date | null; active: boolean }, now = Date.now()) =>
  a.startedAt ? Math.max(1, Math.round(((a.active || !a.stoppedAt ? now : a.stoppedAt.getTime()) - a.startedAt.getTime()) / DAY)) : null;

export function competitorsService(ctx: CoreContext) {
  const { db } = ctx;
  const c = tables.competitors;
  const a = tables.competitorAds;
  const audit = auditService(ctx);

  async function get(actor: Actor, id: string) {
    const [row] = await db.select().from(c).where(and(eq(c.id, id), eq(c.workspaceId, actor.workspaceId)));
    if (!row || (row.appId && !canAccessApp(actor, row.appId))) throw notFound('Competitor');
    return row;
  }

  async function checkApp(actor: Actor, appId: string | null | undefined) {
    if (!appId) return;
    const [app] = await db.select({ id: tables.apps.id }).from(tables.apps).where(and(eq(tables.apps.id, appId), eq(tables.apps.workspaceId, actor.workspaceId)));
    if (!app || !canAccessApp(actor, appId)) throw notFound('App');
  }

  async function itunes(params: Record<string, string>) {
    const url = new URL('https://itunes.apple.com/search');
    for (const [k, v] of Object.entries({ entity: 'software', ...params })) url.searchParams.set(k, v);
    const res = await ctx.connectorFetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw badRequest(`App Store search failed (HTTP ${res.status})`);
    const body = (await res.json()) as { results?: ItunesResult[] };
    return (body.results ?? []).map(mapItunes).filter((x): x is StoreApp => !!x);
  }

  async function libraries(workspaceId: string) {
    const rows = await db.select().from(tables.connections).where(and(eq(tables.connections.workspaceId, workspaceId), eq(tables.connections.status, 'active')));
    return rows.filter((r) => !!ctx.registry.get(r.provider)?.adLibrary);
  }

  /** Search every ad library connection for one competitor and upsert what matches. */
  async function scanOne(row: typeof c.$inferSelect, conns: Awaited<ReturnType<typeof libraries>>) {
    let found = 0;
    let added = 0;
    const errors: string[] = [];
    const seen = new Set<string>();
    for (const conn of conns) {
      try {
        const { connector, actionCtx } = await loadConnection(ctx, conn.id);
        const queries: { terms?: string; advertiserIds?: string[] }[] = [];
        if (row.advertiserIds.length) queries.push({ advertiserIds: row.advertiserIds });
        for (const t of row.searchTerms.length ? row.searchTerms : [row.name]) queries.push({ terms: t });
        for (const q of queries) {
          const ads = await connector.adLibrary!.search(actionCtx, {
            ...q,
            countries: row.countries,
            since: new Date(Date.now() - 365 * DAY).toISOString(),
            limit: 150,
          });
          const mine = ads.filter((ad) => advertiserMatches(ad, row));
          for (const ad of mine) {
            const key = `${conn.provider}:${ad.externalId}`;
            if (seen.has(key)) continue;
            seen.add(key);
            found++;
            const values = {
              advertiserName: ad.advertiserName ?? null,
              body: ad.body?.slice(0, 5000) ?? null,
              title: ad.title?.slice(0, 500) ?? null,
              description: ad.description?.slice(0, 1000) ?? null,
              snapshotUrl: ad.snapshotUrl ?? null,
              media: { videos: (ad.videoUrls ?? []).slice(0, 5), images: (ad.imageUrls ?? []).slice(0, 10) },
              platforms: ad.platforms ?? [],
              languages: ad.languages ?? [],
              startedAt: ad.startedAt ? new Date(ad.startedAt) : null,
              stoppedAt: ad.stoppedAt ? new Date(ad.stoppedAt) : null,
              active: ad.active,
              reach: ad.reach ?? null,
              lastSeenAt: new Date(),
            };
            const ins = await db
              .insert(a)
              .values({ id: newId('cad'), workspaceId: row.workspaceId, competitorId: row.id, source: conn.provider, externalId: ad.externalId, ...values })
              .onConflictDoUpdate({ target: [a.competitorId, a.source, a.externalId], set: values })
              // xmax = 0 only on a freshly inserted row (Postgres upsert idiom).
              .returning({ inserted: sql<boolean>`(xmax = 0)` });
            if (ins[0]?.inserted) added++;
          }
        }
      } catch (err) {
        errors.push(`${ctx.registry.get(conn.provider)?.name ?? conn.provider}: ${(err as Error).message}`);
      }
    }
    await db
      .update(c)
      .set({ lastScannedAt: new Date(), lastError: errors.length ? errors.join('; ').slice(0, 1000) : null })
      .where(eq(c.id, row.id));
    return { competitorId: row.id, found, added, errors };
  }

  const PLAY_HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; Orbitry)', 'Accept-Language': 'en' };
  async function playDetails(pkg: string, country: string): Promise<PlayApp | null> {
    const url = `https://play.google.com/store/apps/details?id=${encodeURIComponent(pkg)}&hl=en&gl=${country}`;
    const res = await ctx.connectorFetch(url, { headers: PLAY_HEADERS, signal: AbortSignal.timeout(12_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw badRequest(`Google Play lookup failed (HTTP ${res.status})`);
    return parsePlayPage(await res.text(), pkg);
  }

  const svc = {
    /**
     * Find apps on Google Play: by package name or store URL (exact), or by name (the public
     * search page, then each result's page). No key needed.
     */
    async playLookup(actor: Actor, raw: { q: string; country?: string; limit?: number }) {
      requireScope(actor, 'intel:read');
      const q = z.object({ q: z.string().trim().min(2).max(300), country: country.default('US'), limit: z.number().int().min(1).max(8).default(5) }).parse(raw);
      const pkg = playPackageOf(q.q);
      if (pkg) {
        const one = await playDetails(pkg, q.country);
        return { data: one ? [one] : [] };
      }
      const url = `https://play.google.com/store/search?q=${encodeURIComponent(q.q)}&c=apps&hl=en&gl=${q.country}`;
      const res = await ctx.connectorFetch(url, { headers: PLAY_HEADERS, signal: AbortSignal.timeout(12_000) });
      if (!res.ok) throw badRequest(`Google Play search failed (HTTP ${res.status})`);
      const ids = [...new Set([...(await res.text()).matchAll(/\/store\/apps\/details\?id=([a-zA-Z0-9._]+)/g)].map((m) => m[1]!))].slice(0, q.limit);
      const found = await Promise.all(ids.map((id) => playDetails(id, q.country).catch(() => null)));
      return { data: found.filter((x): x is PlayApp => !!x) };
    },

    /** Find apps on the App Store by name (iTunes Search API, no key needed). */
    async lookup(actor: Actor, raw: { q: string; country?: string; limit?: number }) {
      requireScope(actor, 'intel:read');
      const q = z.object({ q: z.string().trim().min(2).max(100), country: country.default('US'), limit: z.number().int().min(1).max(25).default(8) }).parse(raw);
      return { data: await itunes({ term: q.q, country: q.country, limit: String(q.limit) }) };
    },

    /**
     * Competitors of one of your apps, by app type: apps in the same App Store category that come up
     * for the same keywords. Pass `term` to steer it (e.g. "habit tracker").
     */
    async suggest(actor: Actor, raw: { appId?: string; term?: string; country?: string; limit?: number }) {
      requireScope(actor, 'intel:read');
      const q = z
        .object({ appId: z.string().optional(), term: z.string().trim().min(2).max(100).optional(), country: country.default('US'), limit: z.number().int().min(1).max(25).default(12) })
        .parse(raw);
      let category: string | null = null;
      let self: string | null = null;
      let term = q.term ?? null;
      if (q.appId) {
        await checkApp(actor, q.appId);
        const [app] = await db.select().from(tables.apps).where(eq(tables.apps.id, q.appId));
        if (app?.iosAppStoreId) {
          const url = new URL('https://itunes.apple.com/lookup');
          url.searchParams.set('id', app.iosAppStoreId);
          url.searchParams.set('country', q.country);
          const res = await ctx.connectorFetch(url, { signal: AbortSignal.timeout(10_000) });
          const me = res.ok ? mapItunes(((await res.json()) as { results?: ItunesResult[] }).results?.[0] ?? {}) : null;
          if (me) {
            category = me.category;
            self = me.iosAppStoreId;
            term ??= me.name.split(/[:\-–|]/)[0]!.trim();
          }
        }
        term ??= app?.name ?? null;
      }
      if (!term) throw badRequest('Give a term, or an app with an App Store id');
      const found = await itunes({ term, country: q.country, limit: '50' });
      category ??= found[0]?.category ?? null;
      const tracked = new Set(
        (await db.select({ id: c.iosAppStoreId }).from(c).where(and(eq(c.workspaceId, actor.workspaceId), isNotNull(c.iosAppStoreId)))).map((r) => r.id),
      );
      const data = found
        .filter((x) => x.iosAppStoreId !== self && (!category || x.category === category))
        .sort((x, y) => (y.ratingCount ?? 0) - (x.ratingCount ?? 0))
        .slice(0, q.limit)
        .map((x) => ({ ...x, tracked: tracked.has(x.iosAppStoreId) }));
      return { term, category, data };
    },

    async list(actor: Actor, opts: { appId?: string } = {}) {
      requireScope(actor, 'intel:read');
      const where = [eq(c.workspaceId, actor.workspaceId)];
      if (opts.appId) where.push(eq(c.appId, opts.appId));
      const rows = (await db.select().from(c).where(and(...where)).orderBy(asc(c.name))).filter((r) => !r.appId || canAccessApp(actor, r.appId));
      if (!rows.length) return { data: [], libraries: (await libraries(actor.workspaceId)).length };
      const now = Date.now();
      const stats = await db
        .select({
          competitorId: a.competitorId,
          total: count(),
          active: sql<number>`count(*) filter (where ${a.active})`.mapWith(Number),
          newThisWeek: sql<number>`count(*) filter (where ${a.startedAt} >= ${new Date(now - 7 * DAY)})`.mapWith(Number),
          winners: sql<number>`count(*) filter (where ${a.active} and ${a.startedAt} <= ${new Date(now - WINNER_DAYS * DAY)})`.mapWith(Number),
          latest: sql<string | null>`max(${a.startedAt})`,
        })
        .from(a)
        .where(inArray(a.competitorId, rows.map((r) => r.id)))
        .groupBy(a.competitorId);
      const by = new Map(stats.map((s) => [s.competitorId, s]));
      return {
        libraries: (await libraries(actor.workspaceId)).length,
        data: rows.map((r) => {
          const s = by.get(r.id);
          return {
            ...r,
            stats: { total: s?.total ?? 0, active: s?.active ?? 0, newThisWeek: s?.newThisWeek ?? 0, winners: s?.winners ?? 0, latestAdAt: s?.latest ? new Date(s.latest).toISOString() : null },
          };
        }),
      };
    },

    get,

    async create(actor: Actor, raw: z.input<typeof competitorInput>) {
      requireScope(actor, 'intel:write');
      await assertWithinPlan(ctx, actor.workspaceId, 'competitors');
      const input = competitorInput.parse(raw);
      await checkApp(actor, input.appId);
      if (input.iosAppStoreId) {
        const [dupe] = await db.select({ id: c.id }).from(c).where(and(eq(c.workspaceId, actor.workspaceId), eq(c.iosAppStoreId, input.iosAppStoreId)));
        if (dupe) throw badRequest('This app is already tracked');
      }
      const [row] = await db
        .insert(c)
        .values({
          id: newId('cpt'),
          workspaceId: actor.workspaceId,
          ...input,
          appId: input.appId ?? null,
          searchTerms: input.searchTerms?.length ? input.searchTerms : [input.name],
        })
        .returning();
      await audit.record(actor, 'competitor.create', { type: 'competitor', id: row!.id }, { name: row!.name });
      // First scan right away so the page has ads to show; failures are stored on the row.
      const conns = await libraries(actor.workspaceId);
      const scan = conns.length ? await scanOne(row!, conns) : null;
      return { ...(await get(actor, row!.id)), scan };
    },

    async update(actor: Actor, id: string, raw: z.input<typeof competitorPatch>) {
      requireScope(actor, 'intel:write');
      await get(actor, id);
      const patch = competitorPatch.parse(raw);
      if (patch.appId !== undefined) await checkApp(actor, patch.appId);
      const [row] = await db.update(c).set(patch).where(eq(c.id, id)).returning();
      await audit.record(actor, 'competitor.update', { type: 'competitor', id: id }, patch);
      return row!;
    },

    async remove(actor: Actor, id: string) {
      requireScope(actor, 'intel:write');
      const row = await get(actor, id);
      await db.delete(c).where(eq(c.id, id));
      await audit.record(actor, 'competitor.delete', { type: 'competitor', id: id }, { name: row.name });
      return { ok: true };
    },

    /** Scan now (one competitor or all of the workspace). */
    async scan(actor: Actor, id?: string) {
      requireScope(actor, 'intel:write');
      const conns = await libraries(actor.workspaceId);
      if (!conns.length) throw badRequest('Connect an ad library first (Meta Ad Library, TikTok Ad Library or the Sandbox)');
      const rows = id ? [await get(actor, id)] : (await db.select().from(c).where(eq(c.workspaceId, actor.workspaceId))).filter((r) => !r.appId || canAccessApp(actor, r.appId));
      const results = [];
      for (const r of rows) results.push(await scanOne(r, conns));
      return { data: results };
    },

    /** Worker tick: scan competitors not scanned in the last 12 hours, a few per run. */
    async scanDue(limit = 5) {
      const due = await db
        .select()
        .from(c)
        .where(or(isNull(c.lastScannedAt), lte(c.lastScannedAt, new Date(Date.now() - SCAN_EVERY_MS))))
        .orderBy(asc(c.lastScannedAt))
        .limit(limit);
      const out = [];
      const cache = new Map<string, Awaited<ReturnType<typeof libraries>>>();
      for (const r of due) {
        if (!cache.has(r.workspaceId)) cache.set(r.workspaceId, await libraries(r.workspaceId));
        const conns = cache.get(r.workspaceId)!;
        if (!conns.length) {
          await db.update(c).set({ lastScannedAt: new Date() }).where(eq(c.id, r.id));
          continue;
        }
        out.push(await scanOne(r, conns));
      }
      return out;
    },

    /** The creative feed: filter, sort by how long ads run (winners first), reach or recency. */
    async ads(actor: Actor, raw: z.input<typeof adsInput>) {
      requireScope(actor, 'intel:read');
      const q = adsInput.parse(raw);
      const allowed = (await db.select({ id: c.id, appId: c.appId, name: c.name, iconUrl: c.iconUrl }).from(c).where(eq(c.workspaceId, actor.workspaceId))).filter(
        (r) => (!r.appId || canAccessApp(actor, r.appId)) && (!q.appId || r.appId === q.appId),
      );
      if (q.competitorId && !allowed.some((r) => r.id === q.competitorId)) throw notFound('Competitor');
      const ids = q.competitorId ? [q.competitorId] : allowed.map((r) => r.id);
      if (!ids.length) return { data: [], total: 0 };
      const now = Date.now();
      const where = [inArray(a.competitorId, ids)];
      if (q.status === 'active') where.push(eq(a.active, true));
      if (q.status === 'inactive') where.push(eq(a.active, false));
      if (q.source) where.push(eq(a.source, q.source));
      if (q.platform) where.push(sql`${a.platforms} @> ${JSON.stringify([q.platform])}::jsonb`);
      if (q.q) where.push(or(ilike(a.body, `%${q.q}%`), ilike(a.title, `%${q.q}%`), ilike(a.advertiserName, `%${q.q}%`))!);
      if (q.saved) where.push(isNotNull(a.savedAt));
      if (q.winners) where.push(eq(a.active, true), lte(a.startedAt, new Date(now - WINNER_DAYS * DAY)));
      const runEnd = sql`coalesce(case when ${a.active} then null else ${a.stoppedAt} end, now())`;
      const order =
        q.sort === 'newest'
          ? [desc(a.startedAt)]
          : q.sort === 'reach'
            ? [sql`${a.reach} desc nulls last`, desc(a.startedAt)]
            : [sql`${runEnd} - ${a.startedAt} desc nulls last`, desc(a.active)];
      const [{ total }] = (await db.select({ total: count() }).from(a).where(and(...where))) as [{ total: number }];
      const rows = await db.select().from(a).where(and(...where)).orderBy(...order).limit(q.limit).offset(q.offset);
      const meta = new Map(allowed.map((r) => [r.id, r]));
      return {
        total,
        data: rows.map((r) => {
          const days = daysRunning(r, now);
          return {
            ...r,
            competitor: { id: r.competitorId, name: meta.get(r.competitorId)?.name ?? '', iconUrl: meta.get(r.competitorId)?.iconUrl ?? null },
            daysRunning: days,
            winner: r.active && (days ?? 0) >= WINNER_DAYS,
            isNew: !!r.startedAt && now - r.startedAt.getTime() < 7 * DAY,
          };
        }),
      };
    },

    /** Swipe file: keep an ad for later. */
    async save(actor: Actor, adId: string, saved: boolean) {
      requireScope(actor, 'intel:write');
      const [row] = await db.select({ id: a.id, competitorId: a.competitorId }).from(a).where(and(eq(a.id, adId), eq(a.workspaceId, actor.workspaceId)));
      if (!row) throw notFound('Ad');
      await get(actor, row.competitorId);
      await db.update(a).set({ savedAt: saved ? new Date() : null }).where(eq(a.id, adId));
      return { id: adId, saved };
    },

    /** Material for the AI brief and dashboards: one competitor's longest-running ads. */
    async topAds(actor: Actor, competitorIds: string[], limit = 12) {
      const res = await svc.ads(actor, { sort: 'longest', limit: 200 });
      return res.data.filter((x) => !competitorIds.length || competitorIds.includes(x.competitorId)).slice(0, limit);
    },

    /** Daily new-ad counts per competitor over the last `days`: the launch cadence chart. */
    async activity(actor: Actor, raw: { days?: number; appId?: string } = {}) {
      requireScope(actor, 'intel:read');
      const days = z.number().int().min(7).max(180).default(60).parse(raw.days);
      const list = (await svc.list(actor, { appId: raw.appId })).data;
      if (!list.length) return { data: [] };
      const since = new Date(Date.now() - days * DAY);
      const rows = await db
        .select({ competitorId: a.competitorId, day: sql<string>`to_char(${a.startedAt}, 'YYYY-MM-DD')`, n: count() })
        .from(a)
        .where(and(inArray(a.competitorId, list.map((x) => x.id)), gte(a.startedAt, since)))
        .groupBy(a.competitorId, sql`to_char(${a.startedAt}, 'YYYY-MM-DD')`);
      return {
        data: list.map((x) => ({
          competitorId: x.id,
          name: x.name,
          days: rows.filter((r) => r.competitorId === x.id).map((r) => ({ date: r.day, launched: r.n })),
        })),
      };
    },
  };
  return svc;
}
