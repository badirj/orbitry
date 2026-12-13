'use client';

import { ArrowDown, ArrowRight, ArrowUp, Lightbulb, Loader2, RefreshCw, Sparkles, Star, X } from 'lucide-react';
import { InsightIcon } from '@/components/InsightIcon';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAi } from '@/components/AiComposer';
import { AppIcon, BrandLogo } from '@/components/Logo';
import { Sparkline } from '@/components/motion';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { useApps, useCurrentApp } from '@/lib/current-app';
import { fmtGoal, statusLabel, type Goal } from '@/lib/goals';
import { PageHead } from '@/components/PageGuide';

interface Insight {
  id: string;
  appId: string | null;
  kind: 'anomaly' | 'fatigue' | 'stale' | 'goal';
  severity: 'good' | 'info' | 'warn' | 'bad';
  title: string;
  body: string;
  metric: string | null;
  data: { series?: number[]; change?: number; campaignId?: string; provider?: string; connectionId?: string };
  status: 'new' | 'seen' | 'dismissed';
  detectedAt: string;
}
interface Delta { value: number; previous: number }
interface Report {
  id: string;
  periodFrom: string;
  periodTo: string;
  sentAt: string | null;
  data: {
    totals: Record<string, Delta>;
    roas: { value: number | null; previous: number | null };
    apps: { id: string; name: string; iconUrl: string | null; revenue: number; spend: number; installs: number }[];
    campaigns: { id: string | null; name: string; provider: string | null; spend: number; installs: number; cpi: number | null; ctr: number | null }[];
    reviews: { count: number; averageRating: number | null };
    postsPublished: number;
    insights: { id: string; severity: string; title: string }[];
    goals?: { id: string; label: string; app: string | null; metric: string; target: number; actual: number | null; forecast: number | null; status: Goal['status'] }[];
  };
  narrative: { headline: string; summary: string; wins: string[]; risks: string[]; next: string[] } | null;
}

const KINDS = [
  ['', 'All'],
  ['anomaly', 'Anomalies'],
  ['fatigue', 'Creative fatigue'],
  ['goal', 'Goals'],
  ['stale', 'Data health'],
] as const;
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const num = (n: number) => Math.round(n).toLocaleString('en-US');
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 60 ? `${Math.max(m, 1)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export default function InsightsPage() {
  return <Shell>{(me) => <Insights canWrite={me.canWrite} />}</Shell>;
}

function Insights({ canWrite }: { canWrite: boolean }) {
  const [tab, setTab] = useState<'feed' | 'reports'>(() => (typeof window !== 'undefined' && window.location.hash === '#reports' ? 'reports' : 'feed'));
  return (
    <>
      <PageHead
        title="Insights"
        lead="What Orbitry noticed on its own, so you do not have to watch every chart: numbers far from normal, ads wearing out, sources that stopped syncing. A growth report arrives every Monday."
        guide={{ id: 'insights', steps: [{ title: 'Watched after every sync', body: 'Each metric is compared with its normal range for that day of the week.' }, { title: 'Only what is unusual', body: 'An insight appears when a change is big and unlikely to be noise, with how sure Orbitry is.' }, { title: 'Act on it or dismiss it', body: 'Open what it points to, or dismiss it. Monday’s report sums up the week.' }] }}
      >
        <div className="tabs">
          {(['feed', 'reports'] as const).map((t) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => (setTab(t), history.replaceState(null, '', t === 'reports' ? '#reports' : '#'))}>
              {tab === t && <motion.span layoutId="insights-tab" className="tab-pill" />}
              {t === 'feed' ? 'Feed' : 'Weekly reports'}
            </button>
          ))}
        </div>
      </PageHead>
      {tab === 'feed' ? <Feed canWrite={canWrite} /> : <Reports />}
    </>
  );
}

function Feed({ canWrite }: { canWrite: boolean }) {
  const toast = useToast();
  const apps = useApps();
  const { appId } = useCurrentApp(apps);
  const [kind, setKind] = useState('');
  const [list, setList] = useState<Insight[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    api<{ data: Insight[] }>(`/insights?status=open&limit=100${appId ? `&appId=${appId}` : ''}`).then((r) => setList(r.data));
  useEffect(() => {
    load().catch((e) => toast('err', e.message));
    // Opening the feed counts as reading it.
    const t = setTimeout(() => api('/insights/seen', { method: 'POST' }).then(() => window.dispatchEvent(new CustomEvent('orbitry:counts', { detail: { insights: 0 } }))).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [appId]);

  async function check() {
    setBusy(true);
    try {
      const r = await api<{ added: number }>('/insights/run', { method: 'POST' });
      toast('ok', r.added ? `Found ${r.added} new thing${r.added === 1 ? '' : 's'}` : 'Nothing new. All metrics look normal.');
      await load();
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function dismiss(i: Insight) {
    setList((l) => l && l.filter((x) => x.id !== i.id));
    await api(`/insights/${i.id}`, { method: 'PATCH', body: { status: 'dismissed' } }).catch((e) => toast('err', e.message));
  }

  const shown = list?.filter((i) => !kind || i.kind === kind) ?? [];
  const appOf = (id: string | null) => apps?.find((a) => a.id === id);

  return (
    <>
      <div className="row" style={{ margin: '18px 0 14px', flexWrap: 'wrap', gap: 6 }}>
        {KINDS.map(([k, label]) => (
          <button key={k} className={`toggle-chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>
            {label}
            {list && <span className="muted" style={{ fontSize: 11 }}>{list.filter((i) => !k || i.kind === k).length}</span>}
          </button>
        ))}
        <span className="grow" />
        <button onClick={check} disabled={busy}>
          {busy ? <Loader2 size={14} className="spin-icon" /> : <RefreshCw size={14} />} Check now
        </button>
      </div>

      {list && shown.length === 0 && (
        <div className="empty">
          <span className="empty-icon"><Lightbulb size={20} /></span>
          <b>Nothing unusual</b>
          <p>Orbitry checks every hour: each metric against its 4-week normal, click-through on spending campaigns, and whether every source still syncs. Findings also go to your Slack webhook.</p>
        </div>
      )}
      <div className="list">
        <AnimatePresence initial={false}>
          {shown.map((i, n) => {
            const app = appOf(i.appId);
            const color = i.severity === 'good' ? 'var(--good)' : i.severity === 'bad' ? 'var(--bad)' : i.severity === 'warn' ? 'var(--warn)' : 'var(--accent)';
            return (
              <motion.div
                key={i.id}
                layout
                className={`card insight ${i.severity} ${i.status === 'new' ? 'unread' : ''}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0, transition: { delay: Math.min(n, 10) * 0.03 } }}
                exit={{ opacity: 0, height: 0, marginBottom: -8, paddingTop: 0, paddingBottom: 0 }}
              >
                <InsightIcon i={i} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <b className="grow">{i.title}</b>
                    <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{ago(i.detectedAt)}</span>
                    {canWrite && (
                      <button className="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={() => dismiss(i)}>
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  <p className="muted" style={{ margin: '4px 0 0', fontSize: 13.5 }}>{i.body}</p>
                  <div className="row" style={{ gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                    {app && (
                      <span className="target">
                        <AppIcon src={app.iconUrl} name={app.name} size={18} /> {app.name}
                      </span>
                    )}
                    {i.data.provider && (
                      <span className="target">
                        <BrandLogo id={i.data.provider} size={18} /> {i.kind === 'fatigue' ? 'Campaign' : 'Source'}
                      </span>
                    )}
                    {i.kind === 'goal' && (
                      <Link href="/goals" className="link-arrow">
                        Open goals <ArrowRight size={13} />
                      </Link>
                    )}
                    {i.appId && (i.kind === 'fatigue' || i.kind === 'stale') && (
                      <Link href={`/apps/${i.appId}`} className="link-arrow">
                        {i.kind === 'fatigue' ? 'Review the campaign' : 'Fix the connection'} <ArrowRight size={13} />
                      </Link>
                    )}
                  </div>
                </div>
                {i.data.series && (
                  <div className="insight-spark">
                    <Sparkline data={i.data.series} id={`ins-${i.id}`} color={color} />
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </>
  );
}

function Change({ d, money, inverse }: { d: Delta; money?: boolean; inverse?: boolean }) {
  const change = d.previous ? (d.value - d.previous) / d.previous : null;
  const good = change !== null && (inverse ? change < 0 : change > 0);
  return (
    <div className="card kpi">
      <span className="value">{money ? usd(d.value) : num(d.value)}</span>
      {change !== null ? (
        <span className={`delta ${good ? 'up' : 'down'}`}>
          {change >= 0 ? <ArrowUp size={12} className="ico" /> : <ArrowDown size={12} className="ico" />} {Math.abs(Math.round(change * 100))}% vs week before
        </span>
      ) : (
        <span className="delta muted">no data the week before</span>
      )}
    </div>
  );
}

function Reports() {
  const toast = useToast();
  const ai = useAi();
  const [list, setList] = useState<{ id: string; periodFrom: string; periodTo: string; sentAt: string | null }[] | null>(null);
  const [sel, setSel] = useState<Report | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const open = (id: string) => api<Report>(`/reports/${id}`).then(setSel);
  const load = async () => {
    const r = await api<{ data: NonNullable<typeof list> }>('/reports');
    setList(r.data);
    if (r.data[0] && !sel) await open(r.data[0].id);
  };
  useEffect(() => {
    load().catch((e) => toast('err', e.message));
  }, []);

  async function generate(week: 'last' | 'this') {
    setBusy(week);
    try {
      const r = await api<Report>('/reports', { method: 'POST', body: { week } });
      setSel(r);
      await load();
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function narrate() {
    if (!sel) return;
    setBusy('ai');
    try {
      setSel(await api<Report>(`/reports/${sel.id}/narrative`, { method: 'POST', body: {} }));
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Older reports kept ROAS inside totals; read both shapes.
  const d = sel?.data && { ...sel.data, roas: sel.data.roas ?? (sel.data.totals as unknown as { roas?: Report['data']['roas'] }).roas ?? { value: null, previous: null }, campaigns: sel.data.campaigns ?? [], apps: sel.data.apps ?? [], insights: sel.data.insights ?? [] };
  return (
    <div className="reports">
      <aside className="report-list">
        <div className="field-label" style={{ marginBottom: 8 }}>Weeks</div>
        {list?.map((r) => (
          <button key={r.id} className={`report-item ${sel?.id === r.id ? 'on' : ''}`} onClick={() => open(r.id)}>
            <span>{new Date(`${r.periodFrom}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })} – {new Date(`${r.periodTo}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span>
            {r.sentAt && <span className="muted" style={{ fontSize: 11 }}>sent</span>}
          </button>
        ))}
        {list && !list.length && <p className="muted" style={{ fontSize: 12.5 }}>The first report is written on Monday.</p>}
        <div className="stack" style={{ gap: 6, marginTop: 12 }}>
          <button onClick={() => generate('last')} disabled={!!busy}>{busy === 'last' ? 'Building…' : 'Build last week'}</button>
          <button className="ghost" onClick={() => generate('this')} disabled={!!busy}>{busy === 'this' ? 'Building…' : 'This week so far'}</button>
        </div>
      </aside>

      {!d ? (
        <div className="empty" style={{ flex: 1 }}>
          <span className="empty-icon"><Sparkles size={20} /></span>
          <b>No report yet</b>
          <p>Every Monday Orbitry writes last week’s report and posts it to your Slack webhook. Build one now to see it.</p>
        </div>
      ) : (
        <motion.div key={sel!.id} className="report" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <div className="field-label">Week of {sel!.periodFrom}</div>
              <h2 style={{ margin: '2px 0 0', fontSize: 20 }}>{sel!.narrative?.headline ?? 'Weekly growth report'}</h2>
            </div>
            {ai?.enabled && !sel!.narrative && (
              <button onClick={narrate} disabled={!!busy}>
                {busy === 'ai' ? <Loader2 size={14} className="spin-icon" /> : <Sparkles size={14} />} Write a summary
              </button>
            )}
          </div>

          {sel!.narrative && (
            <motion.div className="card narrative" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <p style={{ marginTop: 0 }}>{sel!.narrative.summary}</p>
              <div className="narr-cols">
                {(['wins', 'risks', 'next'] as const).map((k) =>
                  sel!.narrative![k].length ? (
                    <div key={k}>
                      <div className="field-label">{k === 'wins' ? 'Wins' : k === 'risks' ? 'Risks' : 'Next week'}</div>
                      <ul>{sel!.narrative![k].map((x) => <li key={x}>{x}</li>)}</ul>
                    </div>
                  ) : null,
                )}
              </div>
            </motion.div>
          )}

          <div className="report-kpis">
            {(
              [
                ['Revenue', 'revenue', true, false],
                ['Ad spend', 'spend', true, true],
                ['Installs', 'installs', false, false],
                ['Trials', 'trials_started', false, false],
              ] as const
            ).map(([label, key, money, inverse]) => (
              <div key={key}>
                <div className="field-label">{label}</div>
                <Change d={d.totals[key] ?? { value: 0, previous: 0 }} money={money} inverse={inverse} />
              </div>
            ))}
            <div>
              <div className="field-label">ROAS</div>
              <div className="card kpi">
                <span className="value">{d.roas.value == null ? '–' : `${d.roas.value.toFixed(2)}×`}</span>
                <span className="delta muted">{d.roas.previous == null ? ' ' : `was ${d.roas.previous.toFixed(2)}×`}</span>
              </div>
            </div>
          </div>

          {d.apps.length > 0 && (
            <>
              <h3>By app</h3>
              <div className="rows">
                {d.apps.map((a) => (
                  <div key={a.id} className="r">
                    <AppIcon src={a.iconUrl} name={a.name} size={26} />
                    <b className="grow">{a.name}</b>
                    <span className="num-cell">{usd(a.revenue)}<small>revenue</small></span>
                    <span className="num-cell">{usd(a.spend)}<small>spend</small></span>
                    <span className="num-cell">{num(a.installs)}<small>installs</small></span>
                  </div>
                ))}
              </div>
            </>
          )}

          {d.campaigns.length > 0 && (
            <>
              <h3>Top campaigns by spend</h3>
              <div className="rows">
                {d.campaigns.map((c) => (
                  <div key={c.name} className="r">
                    {c.provider ? <BrandLogo id={c.provider} size={24} /> : <span />}
                    <span className="grow ellipsis">{c.name}</span>
                    <span className="num-cell">{usd(c.spend)}<small>spend</small></span>
                    <span className="num-cell">{num(c.installs)}<small>installs</small></span>
                    <span className="num-cell">{c.cpi == null ? '–' : `$${c.cpi.toFixed(2)}`}<small>CPI</small></span>
                  </div>
                ))}
              </div>
            </>
          )}

          {!!d.goals?.length && (
            <>
              <h3>Goals this month</h3>
              <div className="rows">
                {d.goals.map((g) => {
                  const look = { metric: g.metric, money: ['revenue', 'spend', 'cpi'].includes(g.metric), ratio: ['roas', 'cpi'].includes(g.metric) };
                  const direction = g.metric === 'spend' || g.metric === 'cpi' ? 'at_most' : 'at_least';
                  return (
                    <div key={g.id} className="r">
                      <span className="grow ellipsis">{g.label}{g.app && <span className="muted"> · {g.app}</span>}</span>
                      <span className="num-cell">{fmtGoal(g.actual, look)}<small>so far</small></span>
                      <span className="num-cell">{fmtGoal(g.forecast, look)}<small>forecast</small></span>
                      <span className="num-cell">{fmtGoal(g.target, look)}<small>target</small></span>
                      <span className={`goal-status ${g.status}`}>{statusLabel({ status: g.status, direction })}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          <div className="report-foot">
            <span><b>{d.reviews.count}</b> reviews{d.reviews.averageRating != null && <> · <Star size={12} className="ico star" /> {d.reviews.averageRating}</>}</span>
            <span><b>{d.postsPublished}</b> posts published</span>
            <span><b>{d.insights.length}</b> things noticed</span>
          </div>
        </motion.div>
      )}
    </div>
  );
}
