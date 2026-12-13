'use client';

import { ArrowDown, ArrowRight, ArrowUp, Flame } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CountUp, Item, Sparkline, Stagger } from '@/components/motion';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { useApps, useCurrentApp } from '@/lib/current-app';
import { AppIcon } from '@/components/Logo';
import { SetupChecklist } from '@/components/SetupChecklist';
import { MarketMoves } from '@/components/MarketMoves';
import { HomeSummary } from '@/components/HomeSummary';
import { InfoTip } from '@/components/InfoTip';
import { InsightIcon, type InsightLite } from '@/components/InsightIcon';
import { fmtGoal, statusLabel, type Goal } from '@/lib/goals';

interface Kpi { total: number; previous: number; series: number[] }
interface Home {
  period: { from: string; to: string; days: number };
  apps: { id: string; name: string; iconUrl: string | null; revenue: number; spend: number; installs: number }[];
  kpis: Record<string, Kpi>;
  upcoming: { id: string; title: string | null; caption: string; at: string }[];
  pendingApprovals: number;
  unansweredReviews: number;
  posting: { streakWeeks: number; publishedThisWeek: number };
  topPosts: { id: string; title: string | null; caption: string; stats: { views: number; likes: number; engagementRate: number | null } }[];
  openComments: number;
}

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const num = (n: number) => Math.round(n).toLocaleString('en-US');
const PERIODS = [7, 14, 30, 90] as const;
const DAYS_KEY = 'orbitry:home-days';
const dayOf = (iso: string, plus = 0) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + plus);
  return d;
};
const short = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const range = (a: Date, b: Date) => `${short(a)} – ${short(b)}`;

/** Plain-words meaning of each number, shown behind the "i" on its card. */
const EXPLAIN: Record<string, React.ReactNode> = {
  revenue: <>Money your connected revenue sources report (purchases, subscriptions, ad revenue), in US dollars.</>,
  spend: <>What you paid ad networks in this period. Rising spend is fine <b>when revenue rises with it</b>.</>,
  roas: <><b>Return on ad spend</b>: revenue divided by ad spend. 1.5× means every $1 of ads came back as $1.50. Above 1× the ads pay for themselves.</>,
  installs: <>First-time downloads from the App Store and Google Play.</>,
  trials: <>Free trials started, from RevenueCat or Adapty.</>,
  dau: <>People who opened the app on one day, the most recent day with data. Not a sum.</>,
};
const HINT: Record<string, string> = {
  revenue: 'Total for the period',
  spend: 'Paid to ad networks',
  roas: 'Revenue for each $1 of ads',
  installs: 'New downloads',
  trials: 'Free trials started',
  dau: 'People active in one day',
};
const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

export default function HomePage() {
  return <Shell>{(me) => <Dashboard canWrite={me.canWrite} name={me.user?.name ?? me.user?.email?.split('@')[0] ?? ''} />}</Shell>;
}

function Dashboard({ canWrite, name }: { canWrite: boolean; name: string }) {
  const [home, setHome] = useState<Home | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { appId, app } = useCurrentApp(useApps());
  const [noticed, setNoticed] = useState<InsightLite[]>([]);
  const [days, setDays] = useState<number>(14);
  useEffect(() => {
    const saved = Number(localStorage.getItem(DAYS_KEY));
    if (PERIODS.includes(saved as (typeof PERIODS)[number])) setDays(saved);
  }, []);
  const [goals, setGoals] = useState<Goal[]>([]);
  const load = () => {
    api<{ data: Goal[] }>(`/goals${appId ? `?appId=${appId}` : ''}`).then((r) => setGoals(r.data)).catch(() => {});
    api<{ data: InsightLite[] }>(`/insights?status=open&limit=3${appId ? `&appId=${appId}` : ''}`).then((r) => setNoticed(r.data)).catch(() => {});
    return api<Home>(`/home?days=${days}${appId ? `&appId=${appId}` : ''}`).then(setHome);
  };
  useEffect(() => {
    load().catch((e) => toast('err', e.message));
  }, [appId, days]);

  async function tryDemo() {
    setBusy(true);
    try {
      // Sandbox data goes into the app you are looking at, or a new demo app.
      const target = appId || (await api<{ id: string }>('/apps', { method: 'POST', body: { name: 'Demo app' } })).id;
      const con = await api<{ id: string }>('/connections', { method: 'POST', body: { provider: 'sandbox', appId: target, name: 'Sandbox', credentials: {}, config: { seed: 'demo' } } });
      await api(`/connections/${con.id}/sync`, { method: 'POST' });
      toast('ok', 'Demo app ready with 60 days of sandbox data');
      await load();
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!home) return null;
  const k = home.kpis;
  const has = Object.keys(k).length > 0 && (k.revenue?.total || k.spend?.total || k.installs?.total);
  const roasSeries = k.revenue && k.spend ? k.revenue.series.map((r, i) => (k.spend!.series[i] ? r / k.spend!.series[i]! : 0)) : [];
  const roas = k.spend?.total ? k.revenue!.total / k.spend.total : 0;
  const roasPrev = k.spend?.previous ? k.revenue!.previous / k.spend.previous : 0;

  const cards: { key: string; label: string; value: number; prev: number; series: number[]; fmt: (n: number) => string; color: string; inverse?: boolean }[] = has
    ? [
        { key: 'revenue', label: 'Revenue', value: k.revenue!.total, prev: k.revenue!.previous, series: k.revenue!.series, fmt: usd, color: '#34d399' },
        { key: 'spend', label: 'Ad spend', value: k.spend!.total, prev: k.spend!.previous, series: k.spend!.series, fmt: usd, color: '#a78bfa', inverse: true },
        { key: 'roas', label: 'ROAS', value: roas, prev: roasPrev, series: roasSeries, fmt: (n) => `${n.toFixed(2)}×`, color: '#22d3ee' },
        { key: 'installs', label: 'Installs', value: k.installs!.total, prev: k.installs!.previous, series: k.installs!.series, fmt: num, color: '#f472b6' },
        { key: 'trials', label: 'Trials started', value: k.trials_started!.total, prev: k.trials_started!.previous, series: k.trials_started!.series, fmt: num, color: '#fbbf24' },
        { key: 'dau', label: 'Active users', value: k.active_users!.total, prev: 0, series: k.active_users!.series, fmt: num, color: '#60a5fa' },
      ]
    : [];
  const maxRevenue = Math.max(...home.apps.map((a) => a.revenue), 1);
  const from = dayOf(home.period.from);
  const to = dayOf(home.period.to);
  const prevTo = dayOf(home.period.from, -1);
  const prevFrom = dayOf(home.period.from, -home.period.days);
  const labels = Array.from({ length: home.period.days }, (_, i) => short(dayOf(home.period.from, i)));
  const lastActive = k.active_users ? k.active_users.series.findLastIndex((v) => v > 0) : -1;
  const pickDays = (d: number) => {
    localStorage.setItem(DAYS_KEY, String(d));
    setDays(d);
  };
  const checklist = <SetupChecklist app={app ?? null} canWrite={canWrite} compact={Boolean(has)} />;

  return (
    <>
      <div className="home-head">
        <div className="grow">
          <motion.h1 initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
            {greeting()}
            {name && `, ${name}`}
          </motion.h1>
          <p className="muted row" style={{ margin: 0, gap: 8 }}>
            {app ? <AppIcon src={app.iconUrl} name={app.name} size={18} /> : null}
            <span>{app ? app.name : 'All apps'} ·</span>
            {range(from, to)}, compared with {range(prevFrom, prevTo)}
          </p>
        </div>
        {has ? (
          <div className="seg" role="tablist" aria-label="Period">
            {PERIODS.map((d) => (
              <button key={d} role="tab" aria-selected={days === d} className={days === d ? 'on' : ''} onClick={() => pickDays(d)}>
                {days === d && <motion.span layoutId="home-days-pill" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                <span style={{ position: 'relative' }}>{d} days</span>
              </button>
            ))}
          </div>
        ) : null}
        {home.posting.streakWeeks > 0 && (
          <motion.div className="card streak" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', delay: 0.3 }} style={{ padding: '10px 14px' }}>
            <motion.span className="streak-flame" animate={{ scale: [1, 1.15, 1] }} transition={{ repeat: Infinity, duration: 1.8 }}>
              <Flame size={16} />
            </motion.span>
            {home.posting.streakWeeks}-week posting streak
          </motion.div>
        )}
      </div>

      {!has && checklist}
      {has ? <HomeSummary kpis={k} days={home.period.days} scope={app ? app.name : null} appId={app?.id} apps={home.apps} /> : null}

      {!has ? (
        <motion.div className="card glow" style={{ marginTop: 28, padding: 32, textAlign: 'center' }} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <div className="orb" style={{ margin: '0 auto 18px' }} />
          <h2 style={{ marginTop: 0, fontSize: 20 }}>
            Your growth cockpit is <span className="gradient-text">ready</span>
          </h2>
          <p className="muted" style={{ maxWidth: 520, margin: '0 auto 20px' }}>
            {app ? `Connect ${app.name}'s stores, revenue and ad networks to see revenue, spend and installs here, or fill it with sandbox data to look around.` : 'Connect App Store, Play, RevenueCat and your ad networks to see revenue, spend and installs in one place, or look around with realistic sandbox data first.'}
          </p>
          {canWrite && (
            <div className="row" style={{ justifyContent: 'center' }}>
              {app && (
                <Link href={`/apps/${app.id}#connect`} className="button primary">
                  Connect a source
                </Link>
              )}
              <button className={app ? '' : 'primary'} onClick={tryDemo} disabled={busy}>
                {busy ? 'Setting up…' : 'Try it with sandbox data'}
              </button>
              {!app && (
                <Link href="/welcome" className="button">
                  Add your app
                </Link>
              )}
            </div>
          )}
        </motion.div>
      ) : (
        <Stagger className="grid" style={{ marginTop: 24, gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {cards.map((c) => {
            const delta = c.prev ? ((c.value - c.prev) / c.prev) * 100 : null;
            const good = delta !== null && (c.inverse ? delta < 0 : delta > 0);
            return (
              <Item key={c.key} className="card kpi interactive">
                <span className="label">
                  <span style={{ width: 7, height: 7, borderRadius: 9, background: c.color, boxShadow: `0 0 10px ${c.color}` }} />
                  {c.label}
                  <InfoTip label={`What ${c.label} means`}>{EXPLAIN[c.key]}</InfoTip>
                </span>
                <span className="value">
                  <CountUp value={c.value} format={c.fmt} />
                </span>
                <span className="kpi-hint">{HINT[c.key]}</span>
                <span className="kpi-delta">
                  {c.key === 'dau' ? (
                    lastActive >= 0 ? <>on {labels[lastActive]}</> : 'no data yet'
                  ) : delta === null ? (
                    'nothing to compare with yet'
                  ) : (
                    <>
                      <span className={`delta-pill ${good ? 'up' : 'down'}`}>
                        {delta > 0 ? <ArrowUp size={11} /> : <ArrowDown size={11} />} {Math.abs(delta).toFixed(1)}%
                      </span>
                      vs {range(prevFrom, prevTo)}
                    </>
                  )}
                </span>
                <Sparkline data={c.series} color={c.color} id={c.key} labels={labels} format={c.fmt} />
              </Item>
            );
          })}
        </Stagger>
      )}

      {has ? checklist : null}

      {goals.length > 0 && (
        <>
          <div className="section-head">
            <h2>This month’s goals</h2>
            <Link href="/goals" className="link-arrow">All goals <ArrowRight size={13} /></Link>
          </div>
          <Stagger className="home-goals">
            {goals.slice(0, 4).map((g) => (
              <Item key={g.id}>
                <Link href="/goals" className="home-goal">
                  <div className="row" style={{ gap: 8 }}>
                    <span className="grow ellipsis" style={{ fontWeight: 600 }}>{g.label}{g.app && <span className="muted" style={{ fontWeight: 450 }}> · {g.app.name}</span>}</span>
                    <span className={`goal-status ${g.status}`}>{statusLabel(g)}</span>
                  </div>
                  <div className="row" style={{ gap: 6, marginTop: 6, fontSize: 13 }}>
                    <b>{fmtGoal(g.actual, g)}</b>
                    <span className="muted">/ {fmtGoal(g.target, g)} · forecast {fmtGoal(g.forecast, g)}</span>
                  </div>
                  {!g.ratio && (
                    <div className="goal-bar thin">
                      <span className="fc" style={{ width: `${Math.min(100, ((g.forecast ?? 0) / g.target) * 100)}%` }} />
                      <span className="done" style={{ width: `${Math.min(100, ((g.actual ?? 0) / g.target) * 100)}%` }} />
                    </div>
                  )}
                </Link>
              </Item>
            ))}
          </Stagger>
        </>
      )}

      <MarketMoves />

      {noticed.length > 0 && (
        <>
          <div className="section-head">
            <h2>Orbitry noticed</h2>
            <Link href="/insights" className="link-arrow">All insights <ArrowRight size={13} /></Link>
          </div>
          <Stagger className="home-insights">
            {noticed.map((i) => (
              <Item key={i.id}>
                <Link href="/insights" className="home-insight">
                  <InsightIcon i={i} size={15} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="ellipsis" style={{ fontWeight: 600 }}>{i.title}</div>
                    <div className="muted ellipsis" style={{ fontSize: 12.5 }}>{i.body}</div>
                  </div>
                </Link>
              </Item>
            ))}
          </Stagger>
        </>
      )}

      <div className="grid-2" style={{ marginTop: 14 }}>
        <Stagger delay={0.2}>
          <Item className="card">
            <div className="row">
              <strong className="grow">Apps</strong>
              <Link href="/apps" className="muted" style={{ fontSize: 12 }}>
                All apps <ArrowRight size={12} className="ico" />
              </Link>
            </div>
            <div className="list" style={{ marginTop: 12 }}>
              {home.apps.length === 0 && <span className="muted">No apps yet.</span>}
              {home.apps.map((a, i) => (
                <Link key={a.id} href={`/apps/${a.id}`} style={{ textDecoration: 'none' }}>
                  <div className="row" style={{ padding: '8px 0' }}>
                    <AppIcon src={a.iconUrl} name={a.name} size={30} />
                    <div className="grow">
                      <div>{a.name}</div>
                      <div style={{ height: 4, borderRadius: 4, background: 'var(--panel-hover)', marginTop: 6, overflow: 'hidden' }}>
                        <motion.div
                          style={{ height: '100%', background: 'var(--grad)', borderRadius: 4 }}
                          initial={{ width: 0 }}
                          animate={{ width: `${(a.revenue / maxRevenue) * 100}%` }}
                          transition={{ duration: 1, delay: 0.3 + i * 0.08, ease: [0.22, 1, 0.36, 1] }}
                        />
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      <div>{usd(a.revenue)}</div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {usd(a.spend)} spend · {num(a.installs)} installs
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </Item>
        </Stagger>

        <Stagger delay={0.3} className="list">
          <Item className="card">
            <strong>Waiting on you</strong>
            <div className="list" style={{ marginTop: 10 }}>
              <Link href="/approvals" className="row" style={{ textDecoration: 'none' }}>
                <span className="grow muted">Approvals</span>
                <span className={`badge ${home.pendingApprovals ? 'pending' : ''}`}>{home.pendingApprovals}</span>
              </Link>
              <Link href="/reviews" className="row" style={{ textDecoration: 'none' }}>
                <span className="grow muted">Unanswered reviews (7d)</span>
                <span className="badge">{home.unansweredReviews}</span>
              </Link>
              <Link href="/inbox" className="row" style={{ textDecoration: 'none' }}>
                <span className="grow muted">Open comments</span>
                <span className={`badge ${home.openComments ? 'pending' : ''}`}>{home.openComments}</span>
              </Link>
            </div>
          </Item>
          <Item className="card">
            <div className="row">
              <strong className="grow">Up next</strong>
              <Link href="/calendar" className="muted" style={{ fontSize: 12 }}>
                Calendar <ArrowRight size={12} className="ico" />
              </Link>
            </div>
            <div className="list" style={{ marginTop: 10 }}>
              {home.upcoming.length === 0 && <span className="muted">Nothing scheduled. Queue a post from the calendar.</span>}
              {home.upcoming.map((p) => (
                <div key={p.id} className="row" style={{ alignItems: 'flex-start' }}>
                  <span className="badge scheduled" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {new Date(p.at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
                  </span>
                  <span className="grow" style={{ fontSize: 13 }}>{(p.title || p.caption).slice(0, 70)}</span>
                </div>
              ))}
              <span className="muted" style={{ fontSize: 12 }}>{home.posting.publishedThisWeek} published this week</span>
            </div>
          </Item>
          {home.topPosts.length > 0 && (
            <Item className="card">
              <div className="row">
                <strong className="grow">Top posts (30d)</strong>
                <Link href="/performance" className="muted" style={{ fontSize: 12 }}>
                  Performance <ArrowRight size={12} className="ico" />
                </Link>
              </div>
              <div className="list" style={{ marginTop: 10 }}>
                {home.topPosts.map((p, i) => (
                  <div key={p.id} className="row" style={{ gap: 10 }}>
                    <span className={`rank ${i === 0 ? 'top' : ''}`} style={{ fontSize: 15, width: 18 }}>{i + 1}</span>
                    <span className="grow" style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(p.title || p.caption).slice(0, 60)}</span>
                    <span className="stat">
                      <strong>{Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(p.stats.views)}</strong> views
                    </span>
                  </div>
                ))}
              </div>
            </Item>
          )}
        </Stagger>
      </div>
    </>
  );
}
