'use client';

import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';

interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  condition: { metric: string; op: string; value: number; windowDays: number; minSpendUsd: number };
  action: { type: string; pct?: number };
  cooldownHours: number;
  lastEvaluatedAt: string | null;
}
interface Preview {
  evaluated: number;
  results: { name: string; value: number | null; outcome: string }[];
}

const OPS: Record<string, string> = { gt: '>', gte: '≥', lt: '<', lte: '≤' };

export default function RulesPage() {
  return <Shell>{(me) => <Rules canWrite={me.canWrite} />}</Shell>;
}

function Rules({ canWrite }: { canWrite: boolean }) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [preview, setPreview] = useState<Record<string, Preview>>({});
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ data: Rule[] }>('/rules').then((r) => setRules(r.data));
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
      setError(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const type = String(fd.get('action'));
    await run(async () => {
      await api('/rules', {
        method: 'POST',
        body: {
          name: fd.get('name'),
          condition: {
            metric: fd.get('metric'),
            op: fd.get('op'),
            value: Number(fd.get('value')),
            windowDays: Number(fd.get('windowDays')),
            minSpendUsd: Number(fd.get('minSpendUsd')),
          },
          action: type === 'change_budget' ? { type, pct: Number(fd.get('pct')) } : { type },
          cooldownHours: Number(fd.get('cooldownHours')),
        },
      });
      form.reset();
    });
  }

  return (
    <>
      <h1>Rules</h1>
      <p className="muted">Checked every hour after syncs, on active campaigns. Budget increases still wait in Approvals unless your guardrails say otherwise.</p>
      {error && <p className="error">{error}</p>}
      <div className="list" style={{ marginTop: 16 }}>
        {rules.map((r) => (
          <div key={r.id} className="card">
            <div className="row">
              <div className="grow">
                <strong>{r.name}</strong>{' '}
                <span className="muted">
                  if {r.condition.metric} {OPS[r.condition.op]} {r.condition.value} over {r.condition.windowDays}d (min ${r.condition.minSpendUsd} spend) →{' '}
                  {r.action.type === 'change_budget' ? `budget ${r.action.pct! > 0 ? '+' : ''}${r.action.pct}%` : r.action.type}, cooldown {r.cooldownHours}h
                </span>
              </div>
              <button onClick={() => run(async () => setPreview({ ...preview, [r.id]: await api<Preview>(`/rules/${r.id}/preview`) }))}>Preview</button>
              {canWrite && (
                <button onClick={() => run(() => api(`/rules/${r.id}`, { method: 'PATCH', body: { enabled: !r.enabled } }))}>
                  {r.enabled ? 'Disable' : 'Enable'}
                </button>
              )}
              {canWrite && <button onClick={() => confirm(`Delete "${r.name}"?`) && run(() => api(`/rules/${r.id}`, { method: 'DELETE' }))}>Delete</button>}
            </div>
            {preview[r.id] && (
              <p className="muted">
                {preview[r.id]!.evaluated} active campaigns checked.{' '}
                {preview[r.id]!.results.length
                  ? preview[r.id]!.results.map((x) => `${x.name} (${x.outcome === 'cooldown' ? 'in cooldown' : 'would trigger'})`).join(', ')
                  : 'None match right now.'}
              </p>
            )}
          </div>
        ))}
        {!rules.length && <p className="muted">No rules yet.</p>}
      </div>

      {canWrite && (
        <>
          <h2>New rule</h2>
          <form className="stack card" onSubmit={create}>
            <label>Name<input name="name" required placeholder="Pause expensive campaigns" /></label>
            <div className="row" style={{ gap: 8 }}>
              <label>Metric<select name="metric" defaultValue="cpi">{['cpi', 'spend', 'ad_installs', 'ctr', 'cpm', 'clicks', 'impressions'].map((m) => <option key={m}>{m}</option>)}</select></label>
              <label>Is<select name="op" defaultValue="gt">{Object.entries(OPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label>Value<input name="value" type="number" step="any" required /></label>
              <label>Window (days)<input name="windowDays" type="number" min={1} max={30} defaultValue={3} /></label>
              <label>Min spend ($)<input name="minSpendUsd" type="number" min={0} defaultValue={20} /></label>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <label>Then<select name="action" defaultValue="pause"><option value="pause">pause</option><option value="change_budget">change budget</option><option value="notify">notify only</option></select></label>
              <label>Budget change (%)<input name="pct" type="number" min={-90} max={100} defaultValue={-20} /></label>
              <label>Cooldown (hours)<input name="cooldownHours" type="number" min={1} defaultValue={24} /></label>
            </div>
            <button className="primary">Create rule</button>
          </form>
        </>
      )}
    </>
  );
}
