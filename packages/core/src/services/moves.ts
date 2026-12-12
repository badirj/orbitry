import { tables } from '@orbitry/db';
import { and, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { planById } from '../plans';

const DAY = 86_400_000;

export type MoveKind = 'ads' | 'version' | 'rating' | 'price' | 'name' | 'screenshots' | 'reviews' | 'climb' | 'drop' | 'top10';

export interface Move {
  id: string;
  kind: MoveKind;
  at: string;
  appName: string;
  iconUrl: string | null;
  /** One of your own apps, rather than a competitor. */
  mine: boolean;
  title: string;
  detail: string | null;
  href: string | null;
  /** Beyond what the plan shows: only kind and time are real. */
  locked?: boolean;
}

export interface RankPoint {
  keywordId: string;
  term: string;
  country: string;
  iosAppStoreId: string;
  date: string;
  rank: number | null;
}

/**
 * Keyword rank moves worth a line in the feed: 10+ places up or down between the first and the
 * last day of the window, or a first entry into the top 10. Pure, exported for tests.
 */
export function rankMoves(points: RankPoint[]) {
  const series = new Map<string, RankPoint[]>();
  for (const p of points) {
    const key = `${p.keywordId}:${p.iosAppStoreId}`;
    series.set(key, [...(series.get(key) ?? []), p]);
  }
  const out: { kind: 'climb' | 'drop' | 'top10'; point: RankPoint; from: number | null; to: number | null }[] = [];
  for (const list of series.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const first = list[0]!;
    const last = list[list.length - 1]!;
    if (first === last) continue;
    const from = first.rank;
    const to = last.rank;
    if (to !== null && to <= 10 && (from === null || from > 10)) out.push({ kind: 'top10', point: last, from, to });
    else if (from !== null && to !== null && from - to >= 10) out.push({ kind: 'climb', point: last, from, to });
    else if (from !== null && (to === null ? from <= 50 : to - from >= 10)) out.push({ kind: 'drop', point: last, from, to });
  }
  return out;
}

const compact = (n: number) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}K` : String(n));

const LOCKED_TITLE = 'Upgrade to see this move';

export function movesService(ctx: CoreContext) {
  const { db } = ctx;

  return {
    /**
     * What moved in your market lately: competitors' new ads, listing changes, rating spikes and
     * keyword rank moves, of competitors and of your own apps. Newest first.
     */
    async list(actor: Actor, raw: { days?: number; limit?: number } = {}) {
      requireScope(actor, 'intel:read');
      const days = z.number().int().min(1).max(60).default(14).parse(raw.days);
      const limit = z.number().int().min(1).max(100).default(30).parse(raw.limit);
      const since = new Date(Date.now() - days * DAY);
      const sinceDay = since.toISOString().slice(0, 10);
      const ws = actor.workspaceId;

      const [competitors, apps] = await Promise.all([
        db.select().from(tables.competitors).where(eq(tables.competitors.workspaceId, ws)),
        db.select({ id: tables.apps.id, name: tables.apps.name, iconUrl: tables.apps.iconUrl, iosAppStoreId: tables.apps.iosAppStoreId }).from(tables.apps).where(eq(tables.apps.workspaceId, ws)),
      ]);
      const who = new Map<string, { name: string; iconUrl: string | null; mine: boolean; href: string }>();
      for (const c of competitors) if (c.iosAppStoreId) who.set(c.iosAppStoreId, { name: c.name, iconUrl: c.iconUrl, mine: false, href: `/competitors?id=${c.id}` });
      for (const a of apps) if (a.iosAppStoreId) who.set(a.iosAppStoreId, { name: a.name, iconUrl: a.iconUrl, mine: true, href: `/apps/${a.id}` });

      const moves: Move[] = [];

      // New ads, per competitor and launch day. Only ads that started inside the window: the first
      // scan of a competitor finds its whole back catalogue, which is not news.
      if (competitors.length) {
        const ad = tables.competitorAds;
        const day = sql<string>`to_char(${ad.startedAt}, 'YYYY-MM-DD')`;
        const rows = await db
          .select({ competitorId: ad.competitorId, day, n: count() })
          .from(ad)
          .where(and(eq(ad.workspaceId, ws), gte(ad.startedAt, since)))
          .groupBy(ad.competitorId, day);
        const byId = new Map(competitors.map((c) => [c.id, c]));
        for (const r of rows) {
          const c = byId.get(r.competitorId);
          if (!c) continue;
          moves.push({
            id: `ads:${r.competitorId}:${r.day}`,
            kind: 'ads',
            at: `${r.day}T12:00:00.000Z`,
            appName: c.name,
            iconUrl: c.iconUrl,
            mine: false,
            title: `${c.name} launched ${r.n} new ad${r.n === 1 ? '' : 's'}`,
            detail: null,
            href: `/competitors?id=${c.id}`,
          });
        }
      }

      // Listing changes (both yours and competitors').
      const ev = tables.storeEvents;
      const events = await db.select().from(ev).where(and(eq(ev.workspaceId, ws), gte(ev.at, since))).orderBy(desc(ev.at)).limit(200);
      for (const e of events) {
        const w = who.get(e.iosAppStoreId);
        const name = w?.name ?? e.appName;
        const title =
          e.kind === 'version'
            ? `${name} shipped version ${e.toValue}`
            : e.kind === 'rating'
              ? `${name}'s rating went ${Number(e.toValue) > Number(e.fromValue) ? 'up' : 'down'} to ${e.toValue}`
              : e.kind === 'price'
                ? `${name} changed its price from ${e.fromValue} to ${e.toValue}`
                : e.kind === 'name'
                  ? `${e.fromValue} renamed itself "${e.toValue}"`
                  : e.kind === 'screenshots'
                    ? `${name} changed its screenshots`
                    : `${name} gained ${compact(Number(e.toValue) - Number(e.fromValue))} ratings in a day`;
        moves.push({
          id: `ev:${e.id}`,
          kind: e.kind,
          at: e.at.toISOString(),
          appName: name,
          iconUrl: w?.iconUrl ?? null,
          mine: w?.mine ?? false,
          title,
          detail: e.kind === 'version' && e.detail ? e.detail.slice(0, 160) : e.country !== 'US' ? e.country : null,
          href: w?.href ?? null,
        });
      }

      // Keyword rank moves.
      const kw = tables.asoKeywords;
      const keywords = await db.select({ id: kw.id, term: kw.term, country: kw.country }).from(kw).where(eq(kw.workspaceId, ws));
      if (keywords.length) {
        const r = tables.asoRanks;
        const rows = await db
          .select()
          .from(r)
          .where(and(inArray(r.keywordId, keywords.map((k) => k.id)), gte(r.date, sinceDay)));
        const meta = new Map(keywords.map((k) => [k.id, k]));
        const points = rows.map((x) => ({ keywordId: x.keywordId, term: meta.get(x.keywordId)!.term, country: meta.get(x.keywordId)!.country, iosAppStoreId: x.iosAppStoreId, date: x.date, rank: x.rank }));
        for (const m of rankMoves(points)) {
          const w = who.get(m.point.iosAppStoreId);
          if (!w) continue;
          const pos = (n: number | null) => (n === null ? 'unranked' : `#${n}`);
          const delta = m.from !== null && m.to !== null ? Math.abs(m.from - m.to) : null;
          const title =
            m.kind === 'top10'
              ? `${w.name} entered the top 10 for "${m.point.term}"`
              : m.kind === 'climb'
                ? `${w.name} climbed ${delta} spots for "${m.point.term}"`
                : `${w.name} ${delta === null ? 'fell out of the results' : `dropped ${delta} spots`} for "${m.point.term}"`;
          moves.push({
            id: `rank:${m.point.keywordId}:${m.point.iosAppStoreId}`,
            kind: m.kind,
            at: `${m.point.date}T12:00:00.000Z`,
            appName: w.name,
            iconUrl: w.iconUrl,
            mine: w.mine,
            title,
            detail: `${pos(m.from)} → ${pos(m.to)}${m.point.country !== 'US' ? ` · ${m.point.country}` : ''}`,
            href: w.href,
          });
        }
      }

      moves.sort((a, b) => b.at.localeCompare(a.at));
      const page = moves.slice(0, limit);

      // The hosted Free plan shows the newest few in full.
      const [row] = await db.select({ plan: tables.workspaces.plan }).from(tables.workspaces).where(eq(tables.workspaces.id, ws));
      const visible = ctx.cloud ? planById(row?.plan).movesVisible : null;
      const data =
        visible === null
          ? page
          : page.map((m, i) => (i < visible ? m : { ...m, appName: '', iconUrl: null, title: LOCKED_TITLE, detail: null, href: null, mine: false, locked: true }));
      return { data, total: moves.length, lockedCount: visible === null ? 0 : Math.max(0, page.length - visible), tracking: { competitors: competitors.length, keywords: keywords.length } };
    },
  };
}
