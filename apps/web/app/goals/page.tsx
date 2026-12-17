'use client';

import { Plus, Target, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { AppIcon } from '@/components/Logo';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { useApps, useCurrentApp } from '@/lib/current-app';
import { fmtGoal, statusLabel, type Goal } from '@/lib/goals';
import { PageHead } from '@/components/PageGuide';

const METRICS = [
  { id: 'revenue', label: 'Revenue', hint: 'at least', unit: '$' },
  { id: 'installs', label: 'Installs', hint: 'at least', unit: '' },
  { id: 'trials_started', label: 'Trials', hint: 'at least', unit: '' },
  { id: 'new_subscriptions', label: 'Subscriptions', hint: 'at least', unit: '' },
  { id: 'roas', label: 'ROAS', hint: 'at least', unit: '×' },
  { id: 'spend', label: 'Ad budget', hint: 'at most', unit: '$' },
  { id: 'cpi', label: 'CPI cap', hint: 'at most', unit: '$' },
] as const;

export default function GoalsPage() {
  return <Shell>{(me) => <Goals canWrite={me.canWrite} />}</Shell>;
}

function Goals({ canWrite }: { canWrite: boolean }) {
  const toast = useToast();
  const apps = useApps();
  const { appId } = useCurrentApp(apps);
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [adding, setAdding] = useState(false);
  const load = () => api<{ data: Goal[] }>(`/goals${appId ? `?appId=${appId}` : ''}`).then((r) => setGoals(r.data));
  useEffect(() => {
    load().catch((e) => toast('err', e.message));
  }, [appId]);

  async function remove(g: Goal) {
    if (!confirm(`Delete the ${g.label} goal?`)) return;
    setGoals((l) => l && l.filter((x) => x.id !== g.id));
    await api(`/goals/${g.id}`, { method: 'DELETE' }).catch((e) => toast('err', e.message));
  }

  const month = goals?.[0]?.month ?? new Date().toISOString().slice(0, 7);
  const monthName = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en', { month: 'long', timeZone: 'UTC' });
  const counts = useMemo(() => {
    const c = { good: 0, risk: 0, bad: 0 };
    for (const g of goals ?? []) g.status === 'at_risk' ? c.risk++ : g.status === 'off_track' ? c.bad++ : c.good++;
    return c;
  }, [goals]);

  return (
    <>
      <PageHead
        title="Goals"
        lead={<>Monthly targets for revenue, installs or ad spend. Orbitry projects where {monthName} will land at the last 7 days’ pace and warns you while there is still time to act.</>}
        guide={{ id: 'goals', steps: [{ title: 'Set a target', body: 'Revenue, installs, trials, ROAS or a spend budget, for one app or all of them.' }, { title: 'See where the month lands', body: 'Every day the month’s end is projected from the last 7 days’ pace.' }, { title: 'Get warned early', body: 'On track, at risk or off track, so you can change something mid-month, not after it.' }] }}
      >
        {canWrite && !adding && (
          <button className="primary" onClick={() => setAdding(true)}>
            <Plus size={15} /> New goal
          </button>
        )}
      </PageHead>

      {goals && goals.length > 0 && (
        <div className="goal-summary">
          <span><i className="dot good" /> {counts.good} on track</span>
          <span><i className="dot warn" /> {counts.risk} at risk</span>
          <span><i className="dot bad" /> {counts.bad} off track</span>
          <span className="grow" />
          <span className="muted">{goals[0]!.daysInMonth - goals[0]!.daysGone} days left in {monthName}</span>
        </div>
      )}

      <AnimatePresence>
        {adding && (
          <NewGoal
            apps={apps ?? []}
            defaultApp={appId}
            onClose={() => setAdding(false)}
            onSaved={(g) => {
              setGoals((l) => [g, ...(l ?? []).filter((x) => x.id !== g.id)]);
              setAdding(false);
              toast('ok', `${g.label} goal saved`);
            }}
          />
        )}
      </AnimatePresence>

      {goals && goals.length === 0 && !adding && (
        <div className="empty" style={{ marginTop: 18 }}>
          <span className="empty-icon"><Target size={20} /></span>
          <b>No goals yet</b>
          <p>Set a revenue target, an install goal or a monthly ad budget. Orbitry tracks the pace every hour and posts to Slack when a goal slips.</p>
          {canWrite && <button className="primary" onClick={() => setAdding(true)}><Plus size={15} /> New goal</button>}
        </div>
      )}

      <div className="goal-grid">
        <AnimatePresence initial={false}>
          {goals?.map((g, i) => (
            <motion.div
              key={g.id}
              layout
              className={`card goal ${g.status}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * 0.04 } }}
              exit={{ opacity: 0, scale: 0.97 }}
            >
              <div className="row" style={{ gap: 8 }}>
                {g.app ? <AppIcon src={g.app.iconUrl} name={g.app.name} size={22} /> : <span className="goal-all">All</span>}
                <b className="grow ellipsis">{g.label}{g.app && <span className="muted" style={{ fontWeight: 450 }}> · {g.app.name}</span>}</b>
                <span className={`goal-status ${g.status}`}>{statusLabel(g)}</span>
                {canWrite && (
                  <button className="icon-btn" aria-label="Delete goal" title="Delete goal" onClick={() => remove(g)}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <div className="goal-nums">
                <span className="value">{fmtGoal(g.actual, g)}</span>
                <span className="muted">{g.direction === 'at_most' ? 'of' : '/'} {fmtGoal(g.target, g)}{g.direction === 'at_most' ? (g.ratio ? ' cap' : ' budget') : ''}</span>
              </div>
              {!g.ratio && <Bar g={g} />}
              <PaceChart g={g} />
              <div className="goal-foot">
                <span>Forecast <b>{fmtGoal(g.forecast, g)}</b></span>
                {g.perDay !== null && g.perDay > 0 && g.status !== 'achieved' && (
                  <span>{g.direction === 'at_most' ? 'Room' : 'Needs'} <b>{fmtGoal(g.perDay, g)}</b>/day</span>
                )}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </>
  );
}

function Bar({ g }: { g: Goal }) {
  const done = Math.min(1, (g.actual ?? 0) / g.target);
  const fc = Math.min(1, (g.forecast ?? 0) / g.target);
  return (
    <div className="goal-bar">
      <motion.span className="fc" initial={{ width: 0 }} animate={{ width: `${fc * 100}%` }} transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }} />
      <motion.span className="done" initial={{ width: 0 }} animate={{ width: `${done * 100}%` }} transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1], delay: 0.1 }} />
      <i style={{ left: `${(g.daysGone / g.daysInMonth) * 100}%` }} title="Today" />
    </div>
  );
}

/** Month-to-date line, dashed projection to the end of the month, and the target. */
function PaceChart({ g }: { g: Goal }) {
  const W = 300;
  const H = 86;
  const pts = g.daily.map((v, i) => [i + 1, v] as const).filter((p): p is readonly [number, number] => p[1] !== null);
  const last = pts.at(-1) ?? ([0, g.ratio ? (g.forecast ?? 0) : 0] as const);
  const max = Math.max(g.target, g.forecast ?? 0, ...pts.map((p) => p[1])) * 1.08 || 1;
  const x = (d: number) => (d / g.daysInMonth) * W;
  const y = (v: number) => H - (v / max) * (H - 6) - 2;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const color = g.status === 'off_track' ? 'var(--bad)' : g.status === 'at_risk' ? 'var(--warn)' : 'var(--good)';
  const id = `gp-${g.id}`;
  return (
    <svg className="pace" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.28" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" x2={W} y1={y(g.target)} y2={y(g.target)} className="target-line" />
      {pts.length > 1 && <path d={`${line}L${x(last[0])},${H}L${x(pts[0]![0])},${H}Z`} fill={`url(#${id})`} />}
      {pts.length > 0 && <motion.path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9 }} />}
      {g.forecast !== null && (
        <motion.line
          x1={x(last[0])}
          y1={y(last[1])}
          x2={W}
          y2={y(g.forecast)}
          stroke={color}
          strokeWidth="2"
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.7 }}
          transition={{ delay: 0.8 }}
        />
      )}
    </svg>
  );
}

function NewGoal({ apps, defaultApp, onClose, onSaved }: { apps: { id: string; name: string; iconUrl: string | null }[]; defaultApp: string | null; onClose: () => void; onSaved: (g: Goal) => void }) {
  const toast = useToast();
  const [metric, setMetric] = useState<(typeof METRICS)[number]['id']>('revenue');
  const [appId, setAppId] = useState(defaultApp ?? '');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const m = METRICS.find((x) => x.id === metric)!;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      onSaved(await api<Goal>('/goals', { method: 'POST', body: { metric, target: Number(target), appId: appId || null } }));
    } catch (err) {
      toast('err', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.form className="card new-goal" onSubmit={save} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
      <div className="row">
        <b className="grow">New monthly goal</b>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X size={15} /></button>
      </div>
      <div className="field-label" style={{ marginTop: 12 }}>Metric</div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        {METRICS.map((x) => (
          <button type="button" key={x.id} className={`toggle-chip ${metric === x.id ? 'on' : ''}`} onClick={() => setMetric(x.id)}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="row" style={{ marginTop: 14, gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ flex: '1 1 180px' }}>
          <span className="field-label">App</span>
          <select value={appId} onChange={(e) => setAppId(e.target.value)}>
            <option value="">All apps</option>
            {apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label style={{ flex: '1 1 180px' }}>
          <span className="field-label">{m.hint === 'at most' ? 'No more than' : 'At least'} per month</span>
          <span className="unit-input">
            {m.unit === '$' && <i>$</i>}
            <input type="number" min="0" step="any" required autoFocus value={target} onChange={(e) => setTarget(e.target.value)} placeholder={metric === 'roas' ? '1.5' : metric === 'cpi' ? '2.50' : '10000'} />
            {m.unit === '×' && <i>×</i>}
          </span>
        </label>
        <button className="primary" disabled={busy || !target}>{busy ? 'Saving…' : 'Save goal'}</button>
      </div>
    </motion.form>
  );
}
