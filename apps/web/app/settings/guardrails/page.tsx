'use client';

import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';

type Guardrails = Record<string, number | boolean>;

const FIELDS: { key: string; label: string; kind: 'number' | 'bool' }[] = [
  { key: 'maxDailyBudgetUsd', label: 'Max daily budget per campaign (USD), hard cap', kind: 'number' },
  { key: 'maxIncreasePct', label: 'Max budget increase per change (%), hard cap', kind: 'number' },
  { key: 'requireApprovalForAgents', label: 'Agents need approval to add spend', kind: 'bool' },
  { key: 'agentAutoApproveIncreaseUsd', label: 'Agents may raise budgets by up to this many USD without approval', kind: 'number' },
  { key: 'requireApprovalForRules', label: 'Rules need approval to add spend', kind: 'bool' },
  { key: 'requireApprovalForUsers', label: 'Teammates need approval too', kind: 'bool' },
  { key: 'autoApprovePause', label: 'Pausing runs right away', kind: 'bool' },
  { key: 'requireApprovalForPublishing', label: 'Agent posts and review replies need approval', kind: 'bool' },
  { key: 'pendingTtlHours', label: 'Pending requests expire after (hours)', kind: 'number' },
];

export default function GuardrailsPage() {
  return <Shell>{(me) => <Settings canWrite={me.canWrite} />}</Shell>;
}

function Settings({ canWrite }: { canWrite: boolean }) {
  const [g, setG] = useState<Guardrails | null>(null);
  const [hook, setHook] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    api<{ guardrails: Guardrails; notifyWebhookConfigured: boolean }>('/settings').then((s) => {
      setG(s.guardrails);
      setHook(s.notifyWebhookConfigured);
    });
  }, []);

  async function save(body: unknown) {
    try {
      const s = await api<{ guardrails: Guardrails; notifyWebhookConfigured: boolean }>('/settings', { method: 'PATCH', body });
      setG(s.guardrails);
      setHook(s.notifyWebhookConfigured);
      setMsg('Saved');
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  if (!g) return null;
  return (
    <>
      <h1>Guardrails</h1>
      <p className="muted">Every write from the dashboard, agents (MCP/API) and rules passes through these.</p>
      <form
        className="stack card"
        style={{ marginTop: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          save({
            guardrails: Object.fromEntries(FIELDS.map((f) => [f.key, f.kind === 'bool' ? fd.get(f.key) === 'on' : Number(fd.get(f.key))])),
          });
        }}
      >
        {FIELDS.map((f) =>
          f.kind === 'bool' ? (
            <label key={f.key} className="row" style={{ gap: 8 }}>
              <input type="checkbox" name={f.key} defaultChecked={Boolean(g[f.key])} disabled={!canWrite} /> {f.label}
            </label>
          ) : (
            <label key={f.key}>
              {f.label}
              <input name={f.key} type="number" step="any" defaultValue={Number(g[f.key])} disabled={!canWrite} />
            </label>
          ),
        )}
        {canWrite && <button className="primary">Save guardrails</button>}
      </form>

      <h2>Notifications</h2>
      <form
        className="stack card"
        onSubmit={(e) => {
          e.preventDefault();
          save({ notifyWebhookUrl: String(new FormData(e.currentTarget).get('url')) });
        }}
      >
        <p className="muted" style={{ margin: 0 }}>
          Slack-compatible incoming webhook for approval requests, failed actions and rule alerts. {hook ? 'Configured.' : 'Not set.'}
        </p>
        {canWrite && (
          <>
            <input name="url" type="url" placeholder="https://hooks.slack.com/services/…" required />
            <div className="row" style={{ gap: 8 }}>
              <button className="primary">Save webhook</button>
              {hook && <button type="button" onClick={() => api<{ sent: boolean }>('/settings/test-notification', { method: 'POST' }).then((r) => setMsg(r.sent ? 'Test sent' : 'Test failed'))}>Send test</button>}
              {hook && <button type="button" onClick={() => save({ notifyWebhookUrl: null })}>Remove</button>}
            </div>
          </>
        )}
      </form>
      {msg && <p className="muted">{msg}</p>}
    </>
  );
}
