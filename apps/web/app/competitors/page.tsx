'use client';

import { ArrowRight, ArrowUpRight, Check, RefreshCw, Sparkles, Star, TriangleAlert, Trophy } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Typewriter, useAi } from '@/components/AiComposer';
import { CountUp, Item, Sparkline, Stagger, spring } from '@/components/motion';
import { Shell, type Me } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { useBilling } from '@/lib/billing';
import { api } from '@/lib/api';
import { PageHead } from '@/components/PageGuide';

interface StoreApp {
  iosAppStoreId: string;
  name: string;
  sellerName: string | null;
  iconUrl: string | null;
  storeUrl: string | null;
  category: string | null;
  rating: number | null;
  ratingCount: number | null;
  tracked?: boolean;
}
interface Competitor {
  id: string;
  name: string;
  iconUrl: string | null;
  category: string | null;
  sellerName: string | null;
  lastScannedAt: string | null;
  lastError: string | null;
  stats: { total: number; active: number; newThisWeek: number; winners: number; latestAdAt: string | null };
}
interface Ad {
  id: string;
  source: string;
  competitor: { id: string; name: string; iconUrl: string | null };
  body: string | null;
  title: string | null;
  snapshotUrl: string | null;
  media: { videos: string[]; images: string[] };
  platforms: string[];
  startedAt: string | null;
  active: boolean;
  reach: number | null;
  savedAt: string | null;
  daysRunning: number | null;
  winner: boolean;
  isNew: boolean;
}
interface Brief {
  summary: string;
  basedOn: number;
  angles: { name: string; evidence: string; share: 'dominant' | 'common' | 'rare' }[];
  gaps: string[];
  ideas: { hook: string; concept: string; format: string; basedOn: string }[];
}

const SORTS = [
  { id: 'longest', label: 'Longest running' },
  { id: 'newest', label: 'Newest' },
  { id: 'reach', label: 'Reach' },
] as const;
const VIEWS = [
  { id: 'all', label: 'All ads' },
  { id: 'winners', label: 'Winners' },
  { id: 'active', label: 'Active' },
  { id: 'saved', label: 'Swipe file' },
] as const;
const PLATFORM: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', audience_network: 'Audience Network', messenger: 'Messenger', tiktok: 'TikTok', threads: 'Threads' };
const SOURCE: Record<string, string> = { 'meta-ad-library': 'Meta', 'tiktok-ad-library': 'TikTok', sandbox: 'Sandbox' };
const compact = (n: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export default function CompetitorsPage() {
  return <Shell>{(me) => <Competitors me={me} />}</Shell>;
}

function Icon({ src, name, size = 36 }: { src: string | null; name: string; size?: number }) {
  return src ? (
    <img src={src} alt="" width={size} height={size} className="app-icon" style={{ width: size, height: size }} />
  ) : (
    <span className="app-icon placeholder" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Competitors({ me }: { me: Me }) {
  const toast = useToast();
  const [list, setList] = useState<{ data: Competitor[]; libraries: number } | null>(null);
  const [activity, setActivity] = useState<Record<string, number[]>>({});
  const [ads, setAds] = useState<{ data: Ad[]; total: number } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [view, setView] = useState<(typeof VIEWS)[number]['id']>('all');
  const [sort, setSort] = useState<(typeof SORTS)[number]['id']>('longest');
  const [platform, setPlatform] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [scanning, setScanning] = useState(false);
  const [finder, setFinder] = useState(false);

  const loadList = () =>
    Promise.all([api<{ data: Competitor[]; libraries: number }>('/competitors'), api<{ data: { competitorId: string; days: { date: string; launched: number }[] }[] }>('/intel/activity?days=60')])
      .then(([l, a]) => {
        setList(l);
        const series: Record<string, number[]> = {};
        for (const c of a.data) {
          const by = new Map(c.days.map((d) => [d.date, d.launched]));
          series[c.competitorId] = Array.from({ length: 60 }, (_, i) => by.get(new Date(Date.now() - (59 - i) * 86_400_000).toISOString().slice(0, 10)) ?? 0);
        }
        setActivity(series);
        if (!l.data.length) setFinder(true);
      })
      .catch((e) => toast('err', e.message));

  const loadAds = () => {
    const p = new URLSearchParams({ sort, limit: '60' });
    if (focus) p.set('competitorId', focus);
    if (view === 'winners') p.set('winners', 'true');
    if (view === 'active') p.set('status', 'active');
    if (view === 'saved') p.set('saved', 'true');
    if (platform) p.set('platform', platform);
    if (q.trim()) p.set('q', q.trim());
    return api<{ data: Ad[]; total: number }>(`/intel/ads?${p}`).then(setAds).catch((e) => toast('err', e.message));
  };

  useEffect(() => {
    loadList();
  }, []);
  useEffect(() => {
    const id = setTimeout(loadAds, q ? 250 : 0);
    return () => clearTimeout(id);
  }, [focus, view, sort, platform, q]);

  async function scanAll() {
    setScanning(true);
    try {
      const r = await api<{ data: { added: number; errors: string[] }[] }>('/competitors/scan', { method: 'POST' });
      const added = r.data.reduce((s, x) => s + x.added, 0);
      const errors = r.data.flatMap((x) => x.errors);
      toast(errors.length ? 'err' : 'ok', errors.length ? errors[0]! : added ? `${added} new ad${added === 1 ? '' : 's'} found` : 'No new ads since the last scan');
      await Promise.all([loadList(), loadAds()]);
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setScanning(false);
    }
  }

  async function remove(c: Competitor) {
    if (!confirm(`Stop tracking ${c.name}? Its saved ads are removed too.`)) return;
    await api(`/competitors/${c.id}`, { method: 'DELETE' }).catch((e) => toast('err', e.message));
    if (focus === c.id) setFocus(null);
    loadList();
    loadAds();
  }

  async function toggleSave(ad: Ad) {
    const saved = !ad.savedAt;
    setAds((s) => s && { ...s, data: s.data.map((x) => (x.id === ad.id ? { ...x, savedAt: saved ? new Date().toISOString() : null } : x)) });
    await api(`/intel/ads/${ad.id}/save`, { method: 'POST', body: { saved } }).catch((e) => toast('err', e.message));
    if (view === 'saved' && !saved) setAds((s) => s && { ...s, data: s.data.filter((x) => x.id !== ad.id), total: s.total - 1 });
  }

  const totals = useMemo(() => {
    const d = list?.data ?? [];
    return { tracked: d.length, active: d.reduce((s, c) => s + c.stats.active, 0), fresh: d.reduce((s, c) => s + c.stats.newThisWeek, 0), winners: d.reduce((s, c) => s + c.stats.winners, 0) };
  }, [list]);
  const maxDays = Math.max(30, ...(ads?.data.map((a) => a.daysRunning ?? 0) ?? [0]));
  const platforms = useMemo(() => [...new Set(ads?.data.flatMap((a) => a.platforms) ?? [])], [ads]);

  return (
    <>
      <PageHead
        title="Competitors"
        lead="Every ad your competitors run on Meta and TikTok, and how long each one keeps running. An ad that runs for 30 days or more is almost always making money."
        sources={['meta-ad-library', 'tiktok-ad-library']}
        guide={{ id: 'competitors', steps: [{ title: 'Pick your competitors', body: 'Search the store by name, or take the apps Orbitry finds in your category.' }, { title: 'Ads are scanned every day', body: 'New ads, stopped ads and how long each has run come from the Meta and TikTok ad libraries.' }, { title: 'Learn from what lasts', body: 'Sort by days running. The long runners show the hooks, formats and offers that work in your market.' }] }}
      >
        {me.canWrite && (
          <div className="row" style={{ gap: 8 }}>
            <button className="ghost" onClick={() => setFinder((f) => !f)}>
              {finder ? 'Close' : '+ Add competitors'}
            </button>
            <button onClick={scanAll} disabled={scanning || !list?.data.length || !list.libraries}>
              <RefreshCw size={14} className={scanning ? 'spin-icon' : ''} /> Scan now
            </button>
          </div>
        )}
      </PageHead>

      {list && !list.libraries && (
        <motion.div className="card notice" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} style={{ marginTop: 16 }}>
          <b>Connect an ad library to see ads.</b>{' '}
          <span className="muted">
            Add <b>Meta Ad Library</b> (free, needs a confirmed Facebook identity) or <b>TikTok Ad Library</b> (research access) from any app’s page in{' '}
            <Link href="/apps">Apps</Link>. A <b>Sandbox</b> connection shows realistic demo ads. See <Link href="/connectors">all connectors</Link>.
          </span>
        </motion.div>
      )}

      <AnimatePresence initial={false}>{finder && me.canWrite && <Finder key="finder" onTracked={() => (loadList(), loadAds())} />}</AnimatePresence>

      {list && list.data.length > 0 && (
        <>
          <Stagger className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginTop: 18 }}>
            {(
              [
                ['Tracked apps', totals.tracked, 'var(--accent)'],
                ['Active ads', totals.active, 'var(--accent-2)'],
                ['New this week', totals.fresh, 'var(--good)'],
                ['Winners (30d+)', totals.winners, 'var(--warn)'],
              ] as const
            ).map(([label, value, color]) => (
              <Item key={label} className="card kpi">
                <span className="label">
                  <span className="dot" style={{ background: color }} />
                  {label}
                </span>
                <span className="value">
                  <CountUp value={value} />
                </span>
              </Item>
            ))}
          </Stagger>

          <div className="cpt-strip">
            <motion.button layout className={`cpt-card ${focus === null ? 'on' : ''}`} onClick={() => setFocus(null)}>
              <span className="app-icon placeholder all">∗</span>
              <div>
                <div className="cpt-name">All competitors</div>
                <div className="muted cpt-meta">{list.data.reduce((n, c) => n + c.stats.total, 0)} ads</div>
              </div>
            </motion.button>
            {list.data.map((c) => (
              <motion.div layout key={c.id} className={`cpt-card ${focus === c.id ? 'on' : ''}`} onClick={() => setFocus(focus === c.id ? null : c.id)} role="button" tabIndex={0}>
                {focus === c.id && <motion.span layoutId="cpt-focus" className="cpt-ring" transition={spring} />}
                <Icon src={c.iconUrl} name={c.name} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="cpt-name">{c.name}</div>
                  <div className="muted cpt-meta">
                    {c.stats.active} active · {c.stats.winners} winners
                    {c.stats.newThisWeek > 0 && <span className="new-pill">+{c.stats.newThisWeek} new</span>}
                  </div>
                  <div className="cpt-spark" title="New ads launched, last 60 days">
                    <Sparkline data={activity[c.id] ?? [0, 0]} id={`a-${c.id}`} color="var(--accent-2)" />
                  </div>
                  <div className="cpt-scan" title={c.lastError ?? undefined}>
                    {c.lastError ? <span style={{ color: 'var(--bad)' }}><TriangleAlert size={12} className="ico" /> scan failed</span> : `scanned ${ago(c.lastScannedAt)}`}
                  </div>
                </div>
                {me.canWrite && (
                  <button
                    className="cpt-x ghost"
                    aria-label={`Stop tracking ${c.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      remove(c);
                    }}
                  >
                    ×
                  </button>
                )}
              </motion.div>
            ))}
          </div>

          <BriefPanel competitorIds={focus ? [focus] : []} />

          <div className="row intel-filters">
            <div className="tabs">
              {VIEWS.map((v) => (
                <button key={v.id} className={`tab ${view === v.id ? 'on' : ''}`} onClick={() => setView(v.id)}>
                  {view === v.id && <motion.span layoutId="intel-view" className="tab-pill" />}
                  <span>{v.label}</span>
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: 6 }}>
              {platforms.map((p) => (
                <button key={p} className={`chip ${platform === p ? 'on' : ''}`} onClick={() => setPlatform(platform === p ? null : p)}>
                  {platform === p && <motion.span layoutId="intel-platform" className="chip-pill" />}
                  <span style={{ position: 'relative' }}>{PLATFORM[p] ?? p}</span>
                </button>
              ))}
            </div>
            <div className="grow" />
            <input className="intel-search" placeholder="Search ad copy…" value={q} onChange={(e) => setQ(e.target.value)} />
            <select value={sort} onChange={(e) => setSort(e.target.value as never)} aria-label="Sort ads">
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          {ads && ads.data.length === 0 && (
            <div className="card muted" style={{ textAlign: 'center', padding: 40, marginTop: 14 }}>
              {view === 'saved' ? 'Nothing saved yet. Tap the star on an ad to keep it in your swipe file.' : list.libraries ? 'No ads match. Try another filter, or scan again.' : 'Connect an ad library, then scan.'}
            </div>
          )}

          <motion.div layout className="ad-grid">
            <AnimatePresence mode="popLayout">
              {ads?.data.map((ad, i) => (
                <AdCard key={ad.id} ad={ad} index={i} maxDays={maxDays} onSave={me.canWrite ? () => toggleSave(ad) : undefined} />
              ))}
            </AnimatePresence>
          </motion.div>
          {ads && ads.total > ads.data.length && <p className="muted" style={{ textAlign: 'center', marginTop: 16 }}>Showing {ads.data.length} of {ads.total}. Narrow it down with filters.</p>}
        </>
      )}
    </>
  );
}

function AdCard({ ad, index, maxDays, onSave }: { ad: Ad; index: number; maxDays: number; onSave?: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const days = ad.daysRunning ?? 0;
  return (
    <motion.article
      layout
      className={`ad-card ${ad.winner ? 'winner' : ''}`}
      initial={{ opacity: 0, y: 18, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { ...spring, delay: Math.min(index, 12) * 0.03 } }}
      exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.18 } }}
      whileHover={{ y: -3 }}
      onHoverStart={() => video.current?.play().catch(() => {})}
      onHoverEnd={() => video.current?.pause()}
    >
      <header className="row" style={{ gap: 10 }}>
        <Icon src={ad.competitor.iconUrl} name={ad.competitor.name} size={28} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="cpt-name">{ad.competitor.name}</div>
          <div className="muted" style={{ fontSize: 11.5 }}>
            {SOURCE[ad.source] ?? ad.source} · {ad.platforms.map((p) => PLATFORM[p] ?? p).join(', ') || 'unknown'}
          </div>
        </div>
        {onSave && (
          <motion.button className={`save-btn ${ad.savedAt ? 'on' : ''}`} onClick={onSave} whileTap={{ scale: 0.8 }} aria-label={ad.savedAt ? 'Remove from swipe file' : 'Save to swipe file'}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={ad.savedAt ? 'on' : 'off'} initial={{ scale: 0.3, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0.3 }} transition={spring}>
                <Star size={16} fill={ad.savedAt ? 'currentColor' : 'none'} />
              </motion.span>
            </AnimatePresence>
          </motion.button>
        )}
      </header>

      <div className="ad-badges">
        {ad.winner && <span className="badge winner-badge"><Trophy size={11} className="ico" /> Winner</span>}
        {ad.isNew && <span className="badge draft">New</span>}
        {ad.active ? <span className="badge active">Running</span> : <span className="badge">Stopped</span>}
      </div>

      {ad.media.videos[0] ? (
        <video ref={video} className="ad-media" src={ad.media.videos[0]} muted loop playsInline preload="metadata" />
      ) : ad.media.images[0] ? (
        <img className="ad-media" src={ad.media.images[0]} alt="" loading="lazy" />
      ) : null}

      {ad.body && <p className="ad-body">{ad.body}</p>}
      {ad.title && <div className="ad-cta">{ad.title} <ArrowRight size={13} className="ico" /></div>}

      <footer>
        <div className="row" style={{ justifyContent: 'space-between', fontSize: 12 }}>
          <span>
            <b>{days}</b> <span className="muted">days {ad.active ? 'running' : 'ran'}</span>
          </span>
          {ad.reach != null && <span className="muted">{compact(ad.reach)} reached</span>}
        </div>
        <div className="run-bar">
          <motion.div className="run-fill" initial={{ width: 0 }} animate={{ width: `${Math.max(3, (days / maxDays) * 100)}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1], delay: 0.1 + Math.min(index, 12) * 0.03 }} />
          <span className="run-mark" style={{ left: `${(30 / maxDays) * 100}%` }} title="30 days" />
        </div>
        <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
          <span className="muted" style={{ fontSize: 11.5 }}>Since {ad.startedAt ? new Date(ad.startedAt).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' }) : '–'}</span>
          {ad.snapshotUrl && (
            <a href={ad.snapshotUrl} target="_blank" rel="noreferrer noopener" className="ad-link">
              View ad <ArrowUpRight size={13} className="ico" />
            </a>
          )}
        </div>
      </footer>
    </motion.article>
  );
}

/** Search the App Store, or get apps of the same type as one of yours, and track them in one tap. */
function Finder({ onTracked }: { onTracked: () => void }) {
  const toast = useToast();
  const [apps, setApps] = useState<{ id: string; name: string; iosAppStoreId: string | null }[]>([]);
  const [appId, setAppId] = useState('');
  const [term, setTerm] = useState('');
  const [res, setRes] = useState<{ category?: string | null; data: StoreApp[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  useEffect(() => {
    api<{ data: { id: string; name: string; iosAppStoreId: string | null }[] }>('/apps').then((r) => {
      setApps(r.data);
      const cur = localStorage.getItem('orbitry:app');
      const first = r.data.find((a) => a.id === cur) ?? r.data.find((a) => a.iosAppStoreId) ?? r.data[0];
      if (first) setAppId(first.id);
    });
  }, []);

  async function run(kind: 'suggest' | 'lookup') {
    setBusy(true);
    try {
      const qs = kind === 'suggest' ? new URLSearchParams({ ...(appId ? { appId } : {}), ...(term.trim() ? { term: term.trim() } : {}) }) : new URLSearchParams({ q: term.trim() });
      setRes(await api(`/intel/${kind}?${qs}`));
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function track(a: StoreApp) {
    setAdding(a.iosAppStoreId);
    try {
      const r = await api<{ scan: { found: number } | null }>('/competitors', {
        method: 'POST',
        body: { name: a.name.split(/[:\-–|]/)[0]!.trim() || a.name, iosAppStoreId: a.iosAppStoreId, sellerName: a.sellerName, iconUrl: a.iconUrl, storeUrl: a.storeUrl, category: a.category, appId: appId || null },
      });
      setRes((s) => s && { ...s, data: s.data.map((x) => (x.iosAppStoreId === a.iosAppStoreId ? { ...x, tracked: true } : x)) });
      toast('ok', r.scan ? `Tracking ${a.name}: ${r.scan.found} ads found` : `Tracking ${a.name}`);
      onTracked();
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setAdding(null);
    }
  }

  return (
    <motion.div className="card finder" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} style={{ overflow: 'hidden', marginTop: 16 }}>
      <div style={{ padding: 2 }}>
        <b>Find competitors</b>
        <p className="muted" style={{ margin: '4px 0 12px', fontSize: 13 }}>
          Pick your app to see apps of the same type (same App Store category and keywords), or search any app by name.
        </p>
        <form
          className="row"
          style={{ gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(term.trim() && !appId ? 'lookup' : 'suggest');
          }}
        >
          {apps.length > 0 && (
            <select value={appId} onChange={(e) => setAppId(e.target.value)} aria-label="Your app">
              <option value="">No app</option>
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  Like {a.name}
                </option>
              ))}
            </select>
          )}
          <input className="grow" placeholder={appId ? 'Keywords, optional: "habit tracker"' : 'App name, e.g. Calm'} value={term} onChange={(e) => setTerm(e.target.value)} />
          <button type="submit" disabled={busy || (!appId && term.trim().length < 2)}>
            {busy ? 'Searching…' : 'Find'}
          </button>
          {term.trim().length >= 2 && (
            <button type="button" className="ghost" disabled={busy} onClick={() => run('lookup')}>
              Search by name
            </button>
          )}
        </form>

        {res && (
          <>
            {res.category && (
              <p className="muted" style={{ fontSize: 12, margin: '12px 0 0' }}>
                Category: <b>{res.category}</b>
              </p>
            )}
            <Stagger className="finder-grid">
              {res.data.map((a) => (
                <Item key={a.iosAppStoreId} className="finder-item">
                  <Icon src={a.iconUrl} name={a.name} size={44} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="cpt-name">{a.name}</div>
                    <div className="muted cpt-meta">{a.sellerName}</div>
                    <div className="muted cpt-meta">
                      {a.rating != null && <><Star size={11} className="ico star" /> {a.rating}</>} {a.ratingCount != null && `· ${compact(a.ratingCount)} ratings`}
                    </div>
                  </div>
                  <motion.button className={a.tracked ? 'ghost' : ''} disabled={a.tracked || adding === a.iosAppStoreId} onClick={() => track(a)} whileTap={{ scale: 0.92 }} layout>
                    {a.tracked ? <><Check size={14} /> Tracked</> : adding === a.iosAppStoreId ? 'Scanning…' : 'Track'}
                  </motion.button>
                </Item>
              ))}
            </Stagger>
            {!res.data.length && <p className="muted">No apps found.</p>}
          </>
        )}
      </div>
    </motion.div>
  );
}

/** "Creative brief": the assistant reads the longest-running ads and proposes angles and ideas. */
function BriefPanel({ competitorIds }: { competitorIds: string[] }) {
  const status = useAi();
  const billing = useBilling();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [brief, setBrief] = useState<Brief | null>(null);
  if (!status) return null;
  // Hosted customers cannot set server variables: without AI there is nothing to show them here.
  if (!status.enabled && billing?.cloud !== false) return null;

  async function go() {
    setBusy(true);
    setBrief(null);
    try {
      setBrief(await api<Brief>('/ai/competitor-brief', { method: 'POST', body: { competitorIds } }));
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ai-box" style={{ marginTop: 16 }}>
      <div className="row">
        <span className="ai-spark"><Sparkles size={13} /></span>
        <div className="grow">
          <b>Creative brief</b>
          <div className="muted" style={{ fontSize: 12.5 }}>
            {status.enabled ? 'What their winning ads have in common, what nobody does yet, and 5 ad ideas for you.' : 'Set ANTHROPIC_API_KEY on the server to turn competitor ads into a creative brief.'}
          </div>
        </div>
        {status.enabled && (
          <button onClick={go} disabled={busy}>
            {busy ? 'Reading ads…' : brief ? 'Again' : 'Write brief'}
          </button>
        )}
      </div>
      {busy && (
        <div className="grid" style={{ marginTop: 12 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="shimmer" style={{ height: 90, borderRadius: 12 }} />
          ))}
        </div>
      )}
      {brief && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ marginTop: 12 }}>
          <p className="ai-text">
            <Typewriter text={brief.summary} />
          </p>
          <Stagger className="ai-variants">
            {brief.angles.map((a) => (
              <Item key={a.name} className="ai-variant">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <b>{a.name}</b>
                  <span className={`badge ${a.share === 'dominant' ? 'active' : a.share === 'common' ? 'draft' : ''}`}>{a.share}</span>
                </div>
                <span className="muted" style={{ fontSize: 12.5 }}>{a.evidence}</span>
              </Item>
            ))}
          </Stagger>
          {brief.gaps.length > 0 && (
            <>
              <h3>Nobody is doing</h3>
              <div className="row" style={{ gap: 6 }}>
                {brief.gaps.map((g) => (
                  <span key={g} className="badge pending">{g}</span>
                ))}
              </div>
            </>
          )}
          <h3>Ideas for your next ads</h3>
          <Stagger className="ai-variants">
            {brief.ideas.map((x) => (
              <Item key={x.hook} className="ai-variant">
                <b>“{x.hook}”</b>
                <span style={{ fontSize: 13 }}>{x.concept}</span>
                <span className="muted" style={{ fontSize: 11.5 }}>
                  {x.format} · {x.basedOn}
                </span>
              </Item>
            ))}
          </Stagger>
          <p className="muted" style={{ fontSize: 11.5 }}>Based on {brief.basedOn} ads.</p>
        </motion.div>
      )}
    </div>
  );
}
