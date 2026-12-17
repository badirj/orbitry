'use client';

import { ArrowDown, ArrowUp, Minus, RefreshCw, Sparkles, Star, TriangleAlert } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAi } from '@/components/AiComposer';
import { Item, Sparkline, Stagger, spring } from '@/components/motion';
import { Shell, type Me } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { PageHead } from '@/components/PageGuide';

interface App { id: string; name: string; iosAppStoreId: string | null; iconUrl: string | null }
interface Keyword {
  id: string;
  term: string;
  country: string;
  difficulty: number | null;
  leaders: { iosAppStoreId: string; name: string; iconUrl: string | null }[];
  lastCheckedAt: string | null;
  lastError: string | null;
  rank: number | null;
  change: number | null;
  series: { date: string; rank: number | null }[];
  competitors: { iosAppStoreId: string; name: string; rank: number | null }[];
}
interface Listing {
  iosAppStoreId: string;
  name: string;
  iconUrl: string | null;
  version: string | null;
  versionReleasedAt: string | null;
  rating: number | null;
  ratingCount: number | null;
  newRatings7d: number | null;
  price: number | null;
  currency: string | null;
  mine: boolean;
}
interface StoreEvent {
  id: string;
  appName: string;
  iconUrl: string | null;
  kind: 'version' | 'rating' | 'price' | 'name' | 'screenshots';
  fromValue: string | null;
  toValue: string | null;
  detail: string | null;
  at: string;
  mine: boolean;
}
interface Idea { term: string; intent: string; why: string }

const COUNTRIES = ['US', 'GB', 'DE', 'FR', 'TR', 'ES', 'IT', 'BR', 'JP', 'IN', 'CA', 'AU'];
const compact = (n: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const rankTone = (r: number | null) => (r == null ? 'none' : r <= 10 ? 'top' : r <= 50 ? 'mid' : 'low');
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 60 ? `${Math.max(m, 1)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export default function AsoPage() {
  return <Shell>{(me) => <Aso me={me} />}</Shell>;
}

function Icon({ src, name, size = 32 }: { src: string | null; name: string; size?: number }) {
  return src ? (
    <img src={src} alt="" className="app-icon" style={{ width: size, height: size }} />
  ) : (
    <span className="app-icon placeholder" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Aso({ me }: { me: Me }) {
  const toast = useToast();
  const ai = useAi();
  const [apps, setApps] = useState<App[] | null>(null);
  const [appId, setAppId] = useState('');
  const [country, setCountry] = useState('US');
  const [res, setRes] = useState<{ data: Keyword[]; competitors: { id: string; name: string }[] } | null>(null);
  const [listings, setListings] = useState<Listing[]>([]);
  const [events, setEvents] = useState<StoreEvent[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<Idea[] | null>(null);

  useEffect(() => {
    api<{ data: App[] }>('/apps').then((r) => {
      setApps(r.data);
      const cur = localStorage.getItem('orbitry:app');
      const first = r.data.find((a) => a.id === cur) ?? r.data.find((a) => a.iosAppStoreId) ?? r.data[0];
      if (first) setAppId(first.id);
    });
    loadStore();
  }, []);

  const app = apps?.find((a) => a.id === appId);
  const load = () => app?.iosAppStoreId && api<typeof res>(`/aso/keywords?appId=${appId}&country=${country}`).then(setRes).catch((e) => toast('err', e.message));
  const loadStore = () =>
    Promise.all([api<{ data: Listing[] }>('/aso/listings'), api<{ data: StoreEvent[] }>('/aso/events?limit=30')])
      .then(([l, e]) => (setListings(l.data), setEvents(e.data)))
      .catch(() => {});

  useEffect(() => {
    setRes(null);
    setIdeas(null);
    load();
  }, [appId, country, app?.iosAppStoreId]);

  async function add(terms: string[]) {
    const clean = terms.map((t) => t.trim()).filter((t) => t.length >= 2);
    if (!clean.length) return;
    setBusy('add');
    try {
      const r = await api<{ added: number }>('/aso/keywords', { method: 'POST', body: { appId, terms: clean, country } });
      toast('ok', r.added ? `Tracking ${r.added} keyword${r.added === 1 ? '' : 's'}` : 'Already tracked');
      setInput('');
      setIdeas((x) => x && x.filter((i) => !clean.includes(i.term)));
      await Promise.all([load(), loadStore()]);
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function refresh() {
    setBusy('refresh');
    try {
      const r = await api<{ keywords: number; failed: number; snapshots: number; events: number }>('/aso/refresh', { method: 'POST', body: { appId } });
      toast(r.failed ? 'err' : 'ok', `Checked ${r.keywords} keyword${r.keywords === 1 ? '' : 's'} and ${r.snapshots} listing${r.snapshots === 1 ? '' : 's'}${r.events ? `, ${r.events} change${r.events === 1 ? '' : 's'}` : ''}`);
      await Promise.all([load(), loadStore()]);
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function suggest() {
    setBusy('ideas');
    setIdeas(null);
    try {
      setIdeas((await api<{ keywords: Idea[] }>('/ai/keywords', { method: 'POST', body: { appId, country } })).keywords);
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(k: Keyword) {
    if (!confirm(`Stop tracking "${k.term}"? Its rank history is removed too.`)) return;
    setRes((r) => r && { ...r, data: r.data.filter((x) => x.id !== k.id) });
    await api(`/aso/keywords/${k.id}`, { method: 'DELETE' }).catch((e) => toast('err', e.message));
  }

  const ranked = res?.data.filter((k) => k.rank != null) ?? [];
  const summary = {
    tracked: res?.data.length ?? 0,
    top10: ranked.filter((k) => k.rank! <= 10).length,
    up: res?.data.filter((k) => (k.change ?? 0) > 0).length ?? 0,
    down: res?.data.filter((k) => (k.change ?? 0) < 0).length ?? 0,
  };

  return (
    <>
      <PageHead
        title="App Store"
        lead="Where your app shows up when people search the App Store, how that moves, and what competitors change on their listings."
        sources={['app-store-connect']}
        guide={{ id: 'aso', steps: [{ title: 'Add the searches you want to win', body: 'The words people type to find apps like yours. Orbitry suggests more from your listing.' }, { title: 'Ranks are checked every day', body: 'Per country. Most installs from search go to the top 10, so that is the line to cross.' }, { title: 'Watch competitors’ listings', body: 'New versions, titles, prices and rating moves show up in the changes feed.' }] }}
      >
        {apps && apps.length > 0 && (
          <div className="row" style={{ gap: 8 }}>
            <select value={appId} onChange={(e) => setAppId(e.target.value)} aria-label="App">
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Storefront">
              {COUNTRIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            {me.canWrite && app?.iosAppStoreId && (
              <button onClick={refresh} disabled={!!busy}>
                <RefreshCw size={14} className={busy === 'refresh' ? 'spin-icon' : ''} /> Refresh
              </button>
            )}
          </div>
        )}
      </PageHead>

      {apps && apps.length === 0 && (
        <div className="card notice" style={{ marginTop: 16 }}>
          Add an app first on the <Link href="/apps">Apps</Link> page.
        </div>
      )}
      {app && !app.iosAppStoreId && <LinkStore app={app} canWrite={me.canWrite} onLinked={(id, icon) => setApps((l) => l && l.map((a) => (a.id === app.id ? { ...a, iosAppStoreId: id, iconUrl: icon ?? a.iconUrl } : a)))} />}

      {app?.iosAppStoreId && (
        <>
          <Stagger className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginTop: 18 }}>
            {(
              [
                ['Keywords', summary.tracked, 'var(--accent)'],
                ['In top 10', summary.top10, 'var(--good)'],
                ['Moved up (7d)', summary.up, 'var(--accent-2)'],
                ['Moved down (7d)', summary.down, 'var(--bad)'],
              ] as const
            ).map(([label, value, color]) => (
              <Item key={label} className="card kpi">
                <span className="label">
                  <span className="dot" style={{ background: color }} />
                  {label}
                </span>
                <span className="value">{value}</span>
              </Item>
            ))}
          </Stagger>

          {me.canWrite && (
            <form
              className="row kw-add"
              onSubmit={(e) => {
                e.preventDefault();
                add(input.split(','));
              }}
            >
              <input className="grow" placeholder={`Add keywords, comma separated: habit tracker, daily planner`} value={input} onChange={(e) => setInput(e.target.value)} />
              <button type="submit" disabled={busy === 'add' || input.trim().length < 2}>
                {busy === 'add' ? 'Checking…' : 'Track'}
              </button>
              {ai?.enabled && (
                <button type="button" className="ghost" onClick={suggest} disabled={!!busy}>
                  <Sparkles size={14} className="ai-spark-inline" /> {busy === 'ideas' ? 'Thinking…' : 'Suggest keywords'}
                </button>
              )}
            </form>
          )}

          <AnimatePresence>
            {busy === 'ideas' && (
              <motion.div key="s" className="row" style={{ gap: 6, marginTop: 10 }} exit={{ opacity: 0 }}>
                {[80, 110, 70, 130, 90].map((w, i) => (
                  <span key={i} className="shimmer" style={{ width: w, height: 26, borderRadius: 99 }} />
                ))}
              </motion.div>
            )}
            {ideas && (
              <motion.div key="i" className="ideas" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="muted" style={{ fontSize: 12.5 }}>Tap to track. Hover for why.</span>
                  <button className="ghost" style={{ fontSize: 12 }} onClick={() => add(ideas.map((i) => i.term))}>
                    Track all {ideas.length}
                  </button>
                </div>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  <AnimatePresence>
                    {ideas.map((i, n) => (
                      <motion.button
                        key={i.term}
                        layout
                        className={`chip idea ${i.intent}`}
                        title={i.why}
                        onClick={() => add([i.term])}
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1, transition: { ...spring, delay: n * 0.025 } }}
                        exit={{ opacity: 0, scale: 0.6 }}
                      >
                        + {i.term}
                      </motion.button>
                    ))}
                  </AnimatePresence>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="card kw-card">
            <div className="kw-head">
              <span>Keyword</span>
              <span className="n">Rank</span>
              <span className="n">7d</span>
              <span className="hide-sm">30 days</span>
              <span className="hide-sm">Difficulty</span>
              <span className="hide-sm">Competitors</span>
              <span className="hide-sm hide-md">Top 3</span>
              <span />
            </div>
            {res && res.data.length === 0 && <p className="muted" style={{ padding: 20, margin: 0 }}>No keywords yet for {country}. Add the searches you want to win.</p>}
            {!res && <div className="shimmer" style={{ height: 120, margin: 12, borderRadius: 10 }} />}
            <AnimatePresence initial={false}>
              {res?.data.map((k, i) => {
                // Higher is better on the chart; unranked days sit at the bottom.
                const score = k.series.map((p) => (p.rank == null ? 0 : 201 - p.rank));
                const line = score.length > 1 ? score : [score[0] ?? 0, score[0] ?? 0];
                return (
                  <motion.div
                    key={k.id}
                    layout
                    className="kw-row"
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0, transition: { ...spring, delay: Math.min(i, 15) * 0.025 } }}
                    exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }}
                  >
                    <span className="kw-term" title={k.lastError ?? undefined}>
                      {k.term}
                      {k.lastError && <TriangleAlert size={12} className="ico" style={{ color: 'var(--bad)', marginLeft: 5 }} />}
                    </span>
                    <span className={`n rank ${rankTone(k.rank)}`}>{k.rank == null ? '–' : `#${k.rank}`}</span>
                    <span className={`n delta ${k.change == null ? '' : k.change > 0 ? 'up' : k.change < 0 ? 'down' : ''}`}>
                      {k.change == null || k.change === 0 ? <Minus size={12} className="ico" /> : <>{k.change > 0 ? <ArrowUp size={12} className="ico" /> : <ArrowDown size={12} className="ico" />}{Math.abs(k.change)}</>}
                    </span>
                    <span className="hide-sm kw-spark">
                      <Sparkline data={line} id={`kw-${k.id}`} color={k.rank != null && k.rank <= 10 ? 'var(--good)' : 'var(--accent)'} />
                    </span>
                    <span className="hide-sm">
                      <span className="diff-bar" title={`Difficulty ${k.difficulty ?? '?'} / 100`}>
                        <motion.span initial={{ width: 0 }} animate={{ width: `${k.difficulty ?? 0}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} className={(k.difficulty ?? 0) > 70 ? 'hard' : (k.difficulty ?? 0) > 40 ? 'medium' : 'easy'} />
                      </span>
                      <small className="muted">{k.difficulty ?? '–'}</small>
                    </span>
                    <span className="hide-sm kw-comps">
                      {k.competitors.map((c) => (
                        <span key={c.iosAppStoreId} className={`badge ${c.rank != null && (k.rank == null || c.rank < k.rank) ? 'error' : ''}`} title={c.rank != null && (k.rank == null || c.rank < k.rank) ? `${c.name} ranks above you` : undefined}>
                          {c.name.split(/[:\s]/)[0]} {c.rank == null ? '–' : `#${c.rank}`}
                        </span>
                      ))}
                    </span>
                    <span className="hide-sm hide-md kw-leaders">
                      {k.leaders.map((l) => (
                        <span key={l.iosAppStoreId} title={l.name}>
                          <Icon src={l.iconUrl} name={l.name} size={22} />
                        </span>
                      ))}
                    </span>
                    {me.canWrite ? (
                      <button className="ghost kw-x" aria-label={`Stop tracking ${k.term}`} onClick={() => remove(k)}>
                        ×
                      </button>
                    ) : (
                      <span />
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </>
      )}

      {listings.length > 0 && (
        <>
          <h2>Listings</h2>
          <Stagger className="listing-grid">
            {listings.map((l) => (
              <Item key={l.iosAppStoreId} className={`card listing ${l.mine ? 'mine' : ''}`}>
                <div className="row" style={{ gap: 10 }}>
                  <Icon src={l.iconUrl} name={l.name} size={40} />
                  <div style={{ minWidth: 0 }}>
                    <div className="cpt-name">{l.name}</div>
                    <div className="muted cpt-meta">
                      {l.mine ? 'Your app' : 'Competitor'} · v{l.version ?? '?'}
                      {l.versionReleasedAt && ` · ${ago(l.versionReleasedAt)}`}
                    </div>
                  </div>
                </div>
                <div className="listing-stats">
                  <span>
                    <b><Star size={13} className="ico star" /> {l.rating?.toFixed(2) ?? '–'}</b>
                    <small>rating</small>
                  </span>
                  <span>
                    <b>{l.ratingCount == null ? '–' : compact(l.ratingCount)}</b>
                    <small>ratings</small>
                  </span>
                  <span>
                    <b className={l.newRatings7d ? 'good' : ''}>{l.newRatings7d == null ? '–' : `+${compact(l.newRatings7d)}`}</b>
                    <small>7 days</small>
                  </span>
                  <span>
                    <b>{l.price ? `${l.price} ${l.currency ?? ''}` : 'Free'}</b>
                    <small>price</small>
                  </span>
                </div>
              </Item>
            ))}
          </Stagger>
        </>
      )}

      <h2>Store changes</h2>
      {events.length === 0 ? (
        <p className="muted">Listings are snapshotted daily. New versions, rating moves and price changes of your apps and tracked competitors show up here.</p>
      ) : (
        <div className="timeline">
          {events.map((e, i) => (
            <motion.div key={e.id} className={`tl-item ${e.kind}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.04 }}>
              <span className="tl-dot" />
              <Icon src={e.iconUrl} name={e.appName} size={28} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div>
                  <b>{e.appName}</b>{' '}
                  {e.kind === 'version' && <>shipped <b>v{e.toValue}</b> <span className="muted">(was {e.fromValue})</span></>}
                  {e.kind === 'rating' && <>rating {Number(e.toValue) > Number(e.fromValue) ? <span className="good">rose</span> : <span className="bad">fell</span>} to <b><Star size={12} className="ico star" /> {e.toValue}</b> <span className="muted">from {e.fromValue}</span></>}
                  {e.kind === 'price' && <>changed price to <b>{e.toValue}</b> <span className="muted">from {e.fromValue}</span></>}
                  {e.kind === 'name' && <>renamed to <b>{e.toValue}</b> <span className="muted">from {e.fromValue}</span></>}
                  {e.kind === 'screenshots' && <>changed its screenshots</>}
                  {e.mine && <span className="badge draft" style={{ marginLeft: 6 }}>you</span>}
                </div>
                {e.detail && <p className="tl-notes">{e.detail}</p>}
              </div>
              <span className="muted" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>{ago(e.at)}</span>
            </motion.div>
          ))}
        </div>
      )}
    </>
  );
}

/** First step for an app without an App Store id: find it in the store and link it. */
function LinkStore({ app, canWrite, onLinked }: { app: App; canWrite: boolean; onLinked: (id: string, icon: string | null) => void }) {
  const toast = useToast();
  const [q, setQ] = useState(app.name);
  const [found, setFound] = useState<{ iosAppStoreId: string; name: string; sellerName: string | null; iconUrl: string | null }[] | null>(null);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    try {
      setFound((await api<{ data: NonNullable<typeof found> }>(`/intel/lookup?q=${encodeURIComponent(q)}`)).data);
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }
  async function link(id: string, icon: string | null) {
    try {
      await api(`/apps/${app.id}`, { method: 'PATCH', body: { iosAppStoreId: id, ...(icon && !app.iconUrl ? { iconUrl: icon } : {}) } });
      toast('ok', `${app.name} is linked to its App Store listing`);
      onLinked(id, icon);
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  return (
    <motion.div className="card notice" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} style={{ marginTop: 16 }}>
      <b>Link {app.name} to its App Store listing</b>
      <p className="muted" style={{ margin: '4px 0 12px' }}>Keyword ranks and listing tracking need the app’s App Store id. Find it by name:</p>
      {canWrite ? (
        <form className="row" style={{ gap: 8 }} onSubmit={search}>
          <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit" disabled={q.trim().length < 2}>
            Search
          </button>
        </form>
      ) : (
        <p className="muted">Ask an admin to set it.</p>
      )}
      {found && (
        <Stagger className="finder-grid">
          {found.map((a) => (
            <Item key={a.iosAppStoreId} className="finder-item">
              <Icon src={a.iconUrl} name={a.name} size={40} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="cpt-name">{a.name}</div>
                <div className="muted cpt-meta">{a.sellerName}</div>
              </div>
              <button onClick={() => link(a.iosAppStoreId, a.iconUrl)}>This is it</button>
            </Item>
          ))}
        </Stagger>
      )}
    </motion.div>
  );
}
