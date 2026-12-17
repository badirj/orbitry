'use client';

import { Eye, Trash2, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';
import { PageHead } from '@/components/PageGuide';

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

const OPS: Record<string, string> = { gt: 'above', gte: 'at or above', lt: 'below', lte: 'at or below' };
/** Plain names for the campaign numbers a rule can watch. */
const METRICS: Record<string, string> = {
  cpi: 'Cost per install',
  spend: 'Spend',
  ad_installs: 'Installs from ads',
  ctr: 'Click-through rate',
  cpm: 'Cost per 1,000 views',
  clicks: 'Clicks',
  impressions: 'Ad views',
};

export default function RulesPage() {
  return <Shell>{(me) => <Rules canWrite={me.canWrite} />}</Shell>;
}

function Rules({ canWrite }: { canWrite: boolean }) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [preview, setPreview] = useState<Record<string, Preview>>({});
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState('pause');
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
      setAction('pause');
    });
  }

  return (
    <>
      <PageHead
        title="Rules"
        lead="If-this-then-that rules for your ad campaigns, checked every hour after fresh numbers arrive. Budget increases still wait in Approvals unless your guardrails allow them."
        sources={['google-ads', 'meta-ads', 'tiktok-ads', 'apple-ads']}
        guide={{ id: 'rules', steps: [{ title: 'Pick a condition', body: 'For example: cost per install above $3 over the last 3 days, once at least $50 was spent.' }, { title: 'Pick what happens', body: 'Pause the campaign, change its budget, or just send you a notice.' }, { title: 'Checked every hour', body: 'Only on active campaigns, right after each sync. Every run is logged.' }] }}
      />
      {error && <p className="error">{error}</p>}
      <div className="list" style={{ marginTop: 16 }}>
        {rules.map((r) => (
          <div key={r.id} className="card">
            <div className="row">
              <span className="crumb-icon" style={{ width: 34, height: 34, borderRadius: 10, opacity: r.enabled ? 1 : 0.4 }}><Zap size={16} /></span>
              <div className="grow" style={{ minWidth: 0 }}>
                <strong>{r.name}</strong>
                <div className="rule-line">
                  <span className="tok kw">If</span>
                  <span className="tok">{METRICS[r.condition.metric] ?? r.condition.metric} {OPS[r.condition.op]} {r.condition.value}</span>
                  <span className="tok kw">over</span>
                  <span className="tok">{r.condition.windowDays} days</span>
                  <span className="tok kw">with</span>
                  <span className="tok">≥ ${r.condition.minSpendUsd} spend</span>
                  <span className="tok kw">then</span>
                  <span className="tok act">{r.action.type === 'change_budget' ? `budget ${r.action.pct! > 0 ? '+' : ''}${r.action.pct}%` : r.action.type}</span>
                  <span className="muted" style={{ fontSize: 12 }}>· cooldown {r.cooldownHours}h</span>
                </div>
              </div>
              <button className="icon-btn" title="Preview" aria-label="Preview" onClick={() => run(async () => setPreview({ ...preview, [r.id]: await api<Preview>(`/rules/${r.id}/preview`) }))}><Eye size={15} /></button>
              {canWrite && (
                <input
                  className="switch"
                  type="checkbox"
                  aria-label={r.enabled ? 'Disable rule' : 'Enable rule'}
                  checked={r.enabled}
                  onChange={() => run(() => api(`/rules/${r.id}`, { method: 'PATCH', body: { enabled: !r.enabled } }))}
                />
              )}
              {canWrite && <button className="icon-btn" title="Delete" aria-label="Delete rule" onClick={() => confirm(`Delete "${r.name}"?`) && run(() => api(`/rules/${r.id}`, { method: 'DELETE' }))}><Trash2 size={15} /></button>}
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
        {!rules.length && (
          <div className="empty">
            <span className="empty-icon"><Zap size={20} /></span>
            <b>No rules yet</b>
            <p>Pause expensive campaigns or scale winners automatically. Budget increases still wait in Approvals.</p>
          </div>
        )}
      </div>

      {canWrite && (
        <>
          <h2>New rule</h2>
          <form className="stack card" onSubmit={create} style={{ maxWidth: 'none' }}>
            <label>Name<input name="name" required placeholder="Pause expensive campaigns" /></label>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="tok kw" style={{ alignSelf: 'flex-end', marginBottom: 8 }}>If</span>
              <label>Metric<select name="metric" defaultValue="cpi">{Object.entries(METRICS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label>Is<select name="op" defaultValue="gt">{Object.entries(OPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label>Value<input name="value" type="number" step="any" required /></label>
              <label>Window (days)<input name="windowDays" type="number" min={1} max={30} defaultValue={3} /></label>
              <label>Min spend ($)<input name="minSpendUsd" type="number" min={0} defaultValue={20} /></label>
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="tok kw" style={{ alignSelf: 'flex-end', marginBottom: 8 }}>Then</span>
              <label>Action<select name="action" value={action} onChange={(e) => setAction(e.target.value)}><option value="pause">Pause the campaign</option><option value="change_budget">Change its budget</option><option value="notify">Only notify me</option></select></label>
              {action === 'change_budget' && <label>Budget change (%)<input name="pct" type="number" min={-90} max={100} defaultValue={-20} /></label>}
              <label>Cooldown (hours)<input name="cooldownHours" type="number" min={1} defaultValue={24} /></label>
            </div>
            <button className="primary">Create rule</button>
          </form>
        </>
      )}
    </>
  );
}
