'use client';

import { ArrowRight, Bot, CircleCheckBig, User, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';
import { PageHead } from '@/components/PageGuide';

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
      <PageHead
        title="Approvals"
        lead="Changes that agents, rules and teammates asked for, waiting for your yes. Anything over your hard limits was already turned down by your guardrails."
        guide={{ id: 'approvals', steps: [{ title: 'Something asks for a change', body: 'An agent, a rule or a teammate wants to change a budget, pause a campaign or publish.' }, { title: 'Guardrails check it first', body: 'Changes over your hard limits are turned down. The rest wait here.' }, { title: 'You decide', body: 'Approve and it runs right away, or reject it. Every decision stays in the history.' }] }}
      />
      <div className="tabs" style={{ margin: '16px 0' }}>
        {STATUS.map((s) => (
          <button key={s} className={s === status ? 'on' : ''} onClick={() => setStatus(s)}>
            {s === status && <motion.span layoutId="approvals-tab" className="tab-pill" />}
            {s[0]!.toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {!rows.length && (
        <div className="empty">
          <span className="empty-icon"><CircleCheckBig size={20} /></span>
          <b>{status === 'pending' ? 'All clear' : `Nothing ${status}`}</b>
          <p>{status === 'pending' ? 'When an agent, rule or teammate asks to change spend or publish, it waits here for you.' : 'Requests show up here once they reach this state.'}</p>
        </div>
      )}
      <div className="list">
        {rows.map((r) => (
          <div key={r.id} className="card">
            <div className="row">
              <span className="crumb-icon" style={{ width: 34, height: 34, borderRadius: 10 }}>
                {r.requestedByType === 'api_key' ? <Bot size={17} /> : r.requestedByType === 'system' ? <Zap size={17} /> : <User size={17} />}
              </span>
              <div className="grow">
                <strong>{r.kind.replace(/[._]/g, ' ')}</strong>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  Requested by {r.requestedByType === 'api_key' ? 'an agent' : r.requestedByType === 'system' ? 'a rule' : 'a teammate'} · {new Date(r.createdAt).toLocaleString('en-US')}
                </div>
              </div>
              <span className={`badge ${r.status}`}>{r.status}</span>
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, margin: '12px 0 4px' }}>
              {Object.entries(r.diff).map(([k, [from, to]]) => (
                <span key={k} className="target" style={{ padding: '4px 10px' }}>
                  <span className="muted">{k}</span> <s className="muted">{String(from ?? '?')}</s> <ArrowRight size={12} /> <strong>{String(to)}</strong>
                </span>
              ))}
            </div>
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
