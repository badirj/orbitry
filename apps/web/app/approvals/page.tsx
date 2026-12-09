'use client';

import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';

interface ActionRequest {
  id: string;
  kind: string;
  status: string;
  diff: Record<string, [unknown, unknown]>;
  reason: string | null;
  policyNotes: string[];
  requestedByType: string;
  error: string | null;
  createdAt: string;
}

const STATUS = ['pending', 'executed', 'rejected', 'failed', 'expired', 'canceled'] as const;

export default function ApprovalsPage() {
  return <Shell>{(me) => <Approvals canWrite={me.canWrite} />}</Shell>;
}

function Approvals({ canWrite }: { canWrite: boolean }) {
  const [status, setStatus] = useState<string>('pending');
  const [rows, setRows] = useState<ActionRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ data: ActionRequest[] }>(`/actions?status=${status}`).then((r) => setRows(r.data));
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [status]);

  async function decide(id: string, verb: 'approve' | 'reject') {
    try {
      await api(`/actions/${id}/${verb}`, { method: 'POST', body: {} });
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
  }

  return (
    <>
      <h1>Approvals</h1>
      <p className="muted">Changes requested by agents, rules and teammates. Guardrails already rejected anything over your hard limits.</p>
      <div className="row" style={{ gap: 8, margin: '16px 0' }}>
        {STATUS.map((s) => (
          <button key={s} className={s === status ? 'primary' : ''} onClick={() => setStatus(s)}>
            {s}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {!rows.length && <p className="muted">Nothing {status}.</p>}
      <div className="list">
        {rows.map((r) => (
          <div key={r.id} className="card">
            <div className="row">
              <div className="grow">
                <strong>{r.kind}</strong> <span className="muted">by {r.requestedByType === 'api_key' ? 'agent' : r.requestedByType === 'system' ? 'rule' : 'user'} · {new Date(r.createdAt).toLocaleString()}</span>
              </div>
              <span className="badge">{r.status}</span>
            </div>
            <ul style={{ margin: '8px 0' }}>
              {Object.entries(r.diff).map(([k, [from, to]]) => (
                <li key={k}>
                  {k}: <s>{String(from ?? '?')}</s> → <strong>{String(to)}</strong>
                </li>
              ))}
            </ul>
            {r.reason && <p>“{r.reason}”</p>}
            {r.policyNotes.length > 0 && <p className="muted">{r.policyNotes.join(' · ')}</p>}
            {r.error && <p className="error">{r.error}</p>}
            {canWrite && r.status === 'pending' && (
              <div className="row" style={{ gap: 8 }}>
                <button className="primary" onClick={() => decide(r.id, 'approve')}>Approve &amp; run</button>
                <button onClick={() => decide(r.id, 'reject')}>Reject</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
