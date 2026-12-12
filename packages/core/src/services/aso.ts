import { tables } from '@orbitry/db';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { badRequest, notFound } from '../errors';
import { newId } from '../ids';
import { auditService } from './audit';
import { addDays, today } from './metrics';

/** The App Store search API returns at most 200 results: beyond that an app is "not ranked". */
const DEPTH = 200;
/** One store snapshot per app per day, in this storefront. */
export const SNAPSHOT_COUNTRY = 'US';
const country = z.string().trim().regex(/^[A-Za-z]{2}$/).transform((s) => s.toUpperCase());

interface ItunesApp {
  trackId?: number;
  trackName?: string;
  artworkUrl100?: string;
  artworkUrl512?: string;
  version?: string;
  averageUserRating?: number;
  userRatingCount?: number;
  price?: number;
  currency?: string;
  releaseNotes?: string;
  currentVersionReleaseDate?: string;
  screenshotUrls?: string[];
  description?: string;
  primaryGenreName?: string;
}

/** 0 (nobody established) to 100 (the top 10 are all giants), on a log scale of their rating counts. */
export function difficultyOf(top: { userRatingCount?: number }[]): number {
  const ten = top.slice(0, 10);
  if (!ten.length) return 0;
  const avg = ten.reduce((s, a) => s + Math.log10((a.userRatingCount ?? 0) + 1), 0) / ten.length;
  // log10(1M ratings) = 6 -> 100.
  return Math.max(0, Math.min(100, Math.round((avg / 6) * 100)));
}

export interface StoreState {
  name: string;
  version: string | null;
  rating: number | null;
  ratingCount: number | null;
  price: number | null;
  screenshotUrls: string[];
}

/** Listing changes worth telling someone about. Pure, exported for tests. */
export function diffListing(prev: StoreState, next: StoreState) {
  const out: { kind: 'version' | 'rating' | 'price' | 'name' | 'screenshots' | 'reviews'; from: string | null; to: string | null }[] = [];
  if (next.version && prev.version && next.version !== prev.version) out.push({ kind: 'version', from: prev.version, to: next.version });
  if (next.name !== prev.name) out.push({ kind: 'name', from: prev.name, to: next.name });
  if (next.price != null && prev.price != null && next.price !== prev.price) out.push({ kind: 'price', from: String(prev.price), to: String(next.price) });
  if (next.rating != null && prev.rating != null && Math.abs(next.rating - prev.rating) >= 0.05)
    out.push({ kind: 'rating', from: prev.rating.toFixed(2), to: next.rating.toFixed(2) });
  if (prev.screenshotUrls.length && next.screenshotUrls.length && prev.screenshotUrls.join() !== next.screenshotUrls.join())
    out.push({ kind: 'screenshots', from: String(prev.screenshotUrls.length), to: String(next.screenshotUrls.length) });
  // A day with far more new ratings than usual: a feature, a viral video or a rating prompt.
  if (next.ratingCount != null && prev.ratingCount != null && next.ratingCount - prev.ratingCount >= Math.max(100, prev.ratingCount * 0.02))
    out.push({ kind: 'reviews', from: String(prev.ratingCount), to: String(next.ratingCount) });
  return out;
}

const addInput = z.object({
  appId: z.string(),
  terms: z.array(z.string().trim().toLowerCase().min(2).max(100)).min(1).max(50),
  country: country.default('US'),
});

export function asoService(ctx: CoreContext) {
  const { db } = ctx;
  const k = tables.asoKeywords;
  const r = tables.asoRanks;
  const s = tables.storeSnapshots;
  const ev = tables.storeEvents;
  const audit = auditService(ctx);

  async function itunes<T>(path: 'search' | 'lookup', params: Record<string, string>) {
    const url = new URL(`https://itunes.apple.com/${path}`);
    for (const [key, v] of Object.entries(params)) url.searchParams.set(key, v);
    const res = await ctx.connectorFetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`App Store ${path} failed (HTTP ${res.status})`);
    return ((await res.json()) as { results?: T[] }).results ?? [];
  }

  async function appOf(actor: Actor, appId: string) {
    const [app] = await db.select().from(tables.apps).where(and(eq(tables.apps.id, appId), eq(tables.apps.workspaceId, actor.workspaceId)));
    if (!app || !canAccessApp(actor, app.id)) throw notFound('App');
    return app;
  }

  /** Apps whose rank we record for a keyword: yours and the competitors benchmarked against it (or unassigned). */
  async function targetsFor(workspaceId: string, appId: string) {
    const [app] = await db.select({ id: tables.apps.iosAppStoreId }).from(tables.apps).where(eq(tables.apps.id, appId));
    const comps = await db
      .select({ id: tables.competitors.iosAppStoreId, name: tables.competitors.name, iconUrl: tables.competitors.iconUrl })
      .from(tables.competitors)
      .where(and(eq(tables.competitors.workspaceId, workspaceId), isNotNull(tables.competitors.iosAppStoreId), or(isNull(tables.competitors.appId), eq(tables.competitors.appId, appId))));
    return { mine: app?.id ?? null, competitors: comps.filter((c): c is typeof c & { id: string } => !!c.id) };
  }

  async function check(row: typeof k.$inferSelect) {
    try {
      const results = await itunes<ItunesApp>('search', { term: row.term, country: row.country, entity: 'software', limit: String(DEPTH) });
      const ids = results.map((x) => String(x.trackId));
      const { mine, competitors } = await targetsFor(row.workspaceId, row.appId);
      const date = today();
      const targets = [...new Set([mine, ...competitors.map((c) => c.id)].filter((x): x is string => !!x))];
      for (const id of targets) {
        const pos = ids.indexOf(id);
        const rank = pos === -1 ? null : pos + 1;
        await db
          .insert(r)
          .values({ keywordId: row.id, date, iosAppStoreId: id, rank, results: results.length })
          .onConflictDoUpdate({ target: [r.keywordId, r.date, r.iosAppStoreId], set: { rank, results: results.length } });
      }
      await db
        .update(k)
        .set({
          lastCheckedAt: new Date(),
          lastError: null,
          difficulty: difficultyOf(results),
          leaders: results.slice(0, 3).map((x) => ({ iosAppStoreId: String(x.trackId), name: x.trackName ?? '', iconUrl: x.artworkUrl100 ?? null })),
        })
        .where(eq(k.id, row.id));
      return { keywordId: row.id, ok: true };
    } catch (err) {
      await db.update(k).set({ lastCheckedAt: new Date(), lastError: (err as Error).message.slice(0, 500) }).where(eq(k.id, row.id));
      return { keywordId: row.id, ok: false, error: (err as Error).message };
    }
  }

  /** Snapshot the listings of a workspace's apps and competitors; record what changed since the last snapshot. */
  async function snapshotWorkspace(workspaceId: string) {
    const mine = await db.select({ id: tables.apps.iosAppStoreId }).from(tables.apps).where(and(eq(tables.apps.workspaceId, workspaceId), isNotNull(tables.apps.iosAppStoreId)));
    const comps = await db.select({ id: tables.competitors.iosAppStoreId }).from(tables.competitors).where(and(eq(tables.competitors.workspaceId, workspaceId), isNotNull(tables.competitors.iosAppStoreId)));
    const ids = [...new Set([...mine, ...comps].map((x) => x.id!).filter(Boolean))];
    if (!ids.length) return { snapshots: 0, events: 0 };
    const date = today();
    let snapshots = 0;
    let events = 0;
    for (let i = 0; i < ids.length; i += 100) {
      const found = await itunes<ItunesApp>('lookup', { id: ids.slice(i, i + 100).join(','), country: SNAPSHOT_COUNTRY });
      for (const a of found) {
        if (!a.trackId || !a.trackName) continue;
        const id = String(a.trackId);
        const next = {
          name: a.trackName,
          version: a.version ?? null,
          rating: a.averageUserRating ?? null,
          ratingCount: a.userRatingCount ?? null,
          price: a.price ?? null,
          screenshotUrls: (a.screenshotUrls ?? []).slice(0, 10),
        };
        const [prev] = await db
          .select()
          .from(s)
          .where(and(eq(s.workspaceId, workspaceId), eq(s.iosAppStoreId, id), eq(s.country, SNAPSHOT_COUNTRY), lt(s.date, date)))
          .orderBy(desc(s.date))
          .limit(1);
        if (prev) {
          const changes = diffListing(prev, next);
          // A version can only be announced once even if today's snapshot is rewritten.
          const [already] = await db.select({ id: ev.id }).from(ev).where(and(eq(ev.workspaceId, workspaceId), eq(ev.iosAppStoreId, id), gte(ev.at, new Date(`${date}T00:00:00Z`))));
          if (changes.length && !already) {
            await db.insert(ev).values(
              changes.map((c) => ({
                id: newId('sev'),
                workspaceId,
                iosAppStoreId: id,
                country: SNAPSHOT_COUNTRY,
                appName: next.name,
                kind: c.kind,
                fromValue: c.from,
                toValue: c.to,
                detail: c.kind === 'version' ? (a.releaseNotes ?? '').slice(0, 2000) || null : null,
              })),
            );
            events += changes.length;
          }
        }
        const values = {
          ...next,
          currency: a.currency ?? null,
          releaseNotes: a.releaseNotes?.slice(0, 4000) ?? null,
          versionReleasedAt: a.currentVersionReleaseDate ? new Date(a.currentVersionReleaseDate) : null,
          iconUrl: a.artworkUrl512 ?? a.artworkUrl100 ?? null,
        };
        await db
          .insert(s)
          .values({ workspaceId, iosAppStoreId: id, country: SNAPSHOT_COUNTRY, date, ...values })
          .onConflictDoUpdate({ target: [s.workspaceId, s.iosAppStoreId, s.country, s.date], set: values });
        snapshots++;
      }
    }
    return { snapshots, events };
  }

  return {
    async addKeywords(actor: Actor, raw: z.input<typeof addInput>) {
      requireScope(actor, 'intel:write');
      const q = addInput.parse(raw);
      const app = await appOf(actor, q.appId);
      if (!app.iosAppStoreId) throw badRequest('Set the App Store id of this app first');
      const rows = await db
        .insert(k)
        .values([...new Set(q.terms)].map((term) => ({ id: newId('kw'), workspaceId: actor.workspaceId, appId: app.id, term, country: q.country })))
        .onConflictDoNothing()
        .returning();
      await audit.record(actor, 'aso.keywords_add', { type: 'app', id: app.id }, { terms: rows.map((x) => x.term), country: q.country });
      // Check right away so the table has positions; ~1 request per keyword.
      for (const row of rows) await check(row);
      // First keywords of the day: also snapshot listings so the comparison is not empty.
      const [snap] = await db.select({ d: s.date }).from(s).where(and(eq(s.workspaceId, actor.workspaceId), eq(s.date, today()))).limit(1);
      if (!snap) await snapshotWorkspace(actor.workspaceId).catch((err) => ctx.logger.warn('store snapshot failed', { error: (err as Error).message }));
      return { added: rows.length };
    },

    async removeKeyword(actor: Actor, id: string) {
      requireScope(actor, 'intel:write');
      const [row] = await db.select().from(k).where(and(eq(k.id, id), eq(k.workspaceId, actor.workspaceId)));
      if (!row || !canAccessApp(actor, row.appId)) throw notFound('Keyword');
      await db.delete(k).where(eq(k.id, id));
      await audit.record(actor, 'aso.keyword_remove', { type: 'app', id: row.appId }, { term: row.term });
      return { ok: true };
    },

    /** Keyword table: today's rank, change over `days`, history, difficulty, and where competitors stand. */
    async keywords(actor: Actor, raw: { appId: string; country?: string; days?: number }) {
      requireScope(actor, 'intel:read');
      const q = z.object({ appId: z.string(), country: country.optional(), days: z.number().int().min(7).max(90).default(30) }).parse(raw);
      const app = await appOf(actor, q.appId);
      const where = [eq(k.appId, app.id)];
      if (q.country) where.push(eq(k.country, q.country));
      const rows = await db.select().from(k).where(and(...where)).orderBy(asc(k.term));
      const { mine, competitors } = await targetsFor(actor.workspaceId, app.id);
      if (!rows.length) return { app: { id: app.id, name: app.name, iosAppStoreId: app.iosAppStoreId }, competitors, data: [] };
      const from = addDays(today(), -(q.days - 1));
      const history = await db.select().from(r).where(and(inArray(r.keywordId, rows.map((x) => x.id)), gte(r.date, from))).orderBy(asc(r.date));
      return {
        app: { id: app.id, name: app.name, iosAppStoreId: app.iosAppStoreId },
        competitors,
        data: rows.map((row) => {
          const own = history.filter((h) => h.keywordId === row.id && h.iosAppStoreId === mine);
          const known = own.filter((h) => h.rank !== undefined);
          const now = known.at(-1)?.rank ?? null;
          const then = known.find((h) => h.date >= addDays(today(), -7))?.rank ?? null;
          const latestDate = history.filter((h) => h.keywordId === row.id).at(-1)?.date;
          return {
            id: row.id,
            term: row.term,
            country: row.country,
            difficulty: row.difficulty,
            leaders: row.leaders,
            lastCheckedAt: row.lastCheckedAt,
            lastError: row.lastError,
            rank: now,
            /** Positive = moved up. Null when either end is unranked or unknown. */
            change: now != null && then != null ? then - now : null,
            /** Checked days only; rank null = not in the top 200 that day. */
            series: own.map((h) => ({ date: h.date, rank: h.rank })),
            competitors: competitors.map((c) => ({
              iosAppStoreId: c.id,
              name: c.name,
              rank: history.find((h) => h.keywordId === row.id && h.iosAppStoreId === c.id && h.date === latestDate)?.rank ?? null,
            })),
          };
        }),
      };
    },

    /** Listing changes of your apps and competitors, newest first. */
    async events(actor: Actor, raw: { limit?: number; iosAppStoreId?: string } = {}) {
      requireScope(actor, 'intel:read');
      const limit = z.number().int().min(1).max(200).default(50).parse(raw.limit);
      const where = [eq(ev.workspaceId, actor.workspaceId)];
      if (raw.iosAppStoreId) where.push(eq(ev.iosAppStoreId, raw.iosAppStoreId));
      const rows = await db.select().from(ev).where(and(...where)).orderBy(desc(ev.at)).limit(limit);
      const ids = [...new Set(rows.map((x) => x.iosAppStoreId))];
      const mine = ids.length
        ? new Set((await db.select({ id: tables.apps.iosAppStoreId }).from(tables.apps).where(and(eq(tables.apps.workspaceId, actor.workspaceId), inArray(tables.apps.iosAppStoreId, ids)))).map((x) => x.id))
        : new Set();
      const icons = ids.length
        ? new Map((await db.select({ id: s.iosAppStoreId, icon: s.iconUrl }).from(s).where(and(eq(s.workspaceId, actor.workspaceId), inArray(s.iosAppStoreId, ids)))).map((x) => [x.id, x.icon]))
        : new Map();
      return { data: rows.map((x) => ({ ...x, mine: mine.has(x.iosAppStoreId), iconUrl: icons.get(x.iosAppStoreId) ?? null })) };
    },

    /** Latest snapshot per app: the side-by-side listing comparison. */
    async listings(actor: Actor, raw: { appId?: string } = {}) {
      requireScope(actor, 'intel:read');
      const rows = await db.select().from(s).where(eq(s.workspaceId, actor.workspaceId)).orderBy(desc(s.date));
      const latest = new Map<string, typeof s.$inferSelect>();
      const weekAgo = new Map<string, typeof s.$inferSelect>();
      const cutoff = addDays(today(), -7);
      for (const x of rows) {
        if (!latest.has(x.iosAppStoreId)) latest.set(x.iosAppStoreId, x);
        if (x.date <= cutoff && !weekAgo.has(x.iosAppStoreId)) weekAgo.set(x.iosAppStoreId, x);
      }
      const apps = await db.select().from(tables.apps).where(eq(tables.apps.workspaceId, actor.workspaceId));
      const mineIds = new Set(apps.filter((a) => canAccessApp(actor, a.id) && (!raw.appId || a.id === raw.appId)).map((a) => a.iosAppStoreId));
      return {
        data: [...latest.values()]
          .map((x) => {
            const old = weekAgo.get(x.iosAppStoreId);
            return {
              iosAppStoreId: x.iosAppStoreId,
              name: x.name,
              iconUrl: x.iconUrl,
              version: x.version,
              versionReleasedAt: x.versionReleasedAt,
              rating: x.rating,
              ratingCount: x.ratingCount,
              newRatings7d: old?.ratingCount != null && x.ratingCount != null ? x.ratingCount - old.ratingCount : null,
              price: x.price,
              currency: x.currency,
              screenshots: x.screenshotUrls.length,
              date: x.date,
              mine: mineIds.has(x.iosAppStoreId),
            };
          })
          .sort((a, b) => Number(b.mine) - Number(a.mine) || (b.ratingCount ?? 0) - (a.ratingCount ?? 0)),
      };
    },

    /** Refresh now: keywords of one app (or all) and the workspace's listings. */
    async refresh(actor: Actor, raw: { appId?: string } = {}) {
      requireScope(actor, 'intel:write');
      const where = [eq(k.workspaceId, actor.workspaceId)];
      if (raw.appId) {
        await appOf(actor, raw.appId);
        where.push(eq(k.appId, raw.appId));
      }
      const rows = (await db.select().from(k).where(and(...where))).filter((x) => canAccessApp(actor, x.appId));
      const checks = [];
      for (const row of rows) checks.push(await check(row));
      const listing = await snapshotWorkspace(actor.workspaceId);
      return { keywords: checks.length, failed: checks.filter((c) => !c.ok).length, ...listing };
    },

    /** Worker tick: each keyword once per UTC day (a few per tick), each workspace's listings once per day. */
    async runDue(limit = 20) {
      const startOfDay = new Date(`${today()}T00:00:00Z`);
      const due = await db.select().from(k).where(or(isNull(k.lastCheckedAt), lt(k.lastCheckedAt, startOfDay))).orderBy(asc(k.lastCheckedAt)).limit(limit);
      for (const row of due) await check(row);
      const workspaces = new Set([
        ...(await db.select({ w: tables.apps.workspaceId }).from(tables.apps).where(isNotNull(tables.apps.iosAppStoreId))).map((x) => x.w),
        ...(await db.select({ w: tables.competitors.workspaceId }).from(tables.competitors).where(isNotNull(tables.competitors.iosAppStoreId))).map((x) => x.w),
      ]);
      const done = new Set((await db.select({ w: s.workspaceId }).from(s).where(eq(s.date, today()))).map((x) => x.w));
      let events = 0;
      for (const w of [...workspaces].filter((x) => !done.has(x)).slice(0, 3)) {
        try {
          events += (await snapshotWorkspace(w)).events;
        } catch (err) {
          ctx.logger.warn('store snapshot failed', { workspaceId: w, error: (err as Error).message });
        }
      }
      return { keywords: due.length, events };
    },

    snapshotWorkspace,
  };
}
