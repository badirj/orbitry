'use client';

import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api, fmt } from '@/lib/api';

interface Members {
  members: { userId: string; email: string; name: string | null; role: string }[];
  invites: { id: string; email: string; role: string; expiresAt: string }[];
}

export default function TeamPage() {
  return <Shell>{(me) => <Team canWrite={me.canWrite} />}</Shell>;
}

function Team({ canWrite }: { canWrite: boolean }) {
  const [data, setData] = useState<Members | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Members>('/members').then(setData);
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

  async function invite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const fd = new FormData(formEl);
    await run(async () => {
      const res = await api<{ acceptUrl: string }>('/invites', { method: 'POST', body: { email: fd.get('email'), role: fd.get('role') } });
      setLink(`${window.location.origin}${res.acceptUrl}`);
      formEl.reset();
    });
  }

  return (
    <>
      <h1>Team</h1>
      <p className="muted">Owners and admins can change everything; members can read.</p>
      <div className="rows" style={{ marginTop: 16 }}>
        {data?.members.map((m) => (
          <div key={m.userId} className="r">
            <span className="avatar" style={{ width: 34, height: 34 }}>{(m.name ?? m.email).slice(0, 1).toUpperCase()}</span>
            <div className="grow" style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{m.name ?? m.email.split('@')[0]}</div>
              <div className="muted ellipsis" style={{ fontSize: 12.5 }}>{m.email}</div>
            </div>
            {canWrite && m.role !== 'owner' ? (
              <select
                value={m.role}
                onChange={(e) => run(() => api(`/members/${m.userId}`, { method: 'PATCH', body: { role: e.target.value } }))}
              >
                <option value="admin">admin</option>
                <option value="member">member</option>
              </select>
            ) : (
              <span className="badge">{m.role}</span>
            )}
            {canWrite && m.role !== 'owner' && (
              <button onClick={() => confirm(`Remove ${m.email}?`) && run(() => api(`/members/${m.userId}`, { method: 'DELETE' }))}>
                Remove
              </button>
            )}
          </div>
        ))}
        {data?.invites.map((i) => (
          <div key={i.id} className="r">
            <span className="avatar" style={{ width: 34, height: 34, background: 'rgba(var(--ink),0.08)', color: 'var(--muted)' }}>@</span>
            <div className="grow" style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{i.email}</div>
              <div className="muted" style={{ fontSize: 12.5 }}>Invited as {i.role} · expires {fmt.date(i.expiresAt)}</div>
            </div>
            <span className="badge pending">invited</span>
            {canWrite && <button onClick={() => confirm(`Revoke the invite for ${i.email}? Its link stops working.`) && run(() => api(`/invites/${i.id}`, { method: 'DELETE' }))}>Revoke</button>}
          </div>
        ))}
      </div>

      {link && (
        <div className="card" style={{ marginTop: 16 }}>
          <strong>Invite link</strong>
          <p className="muted">Send it to them yourself. It works once and expires in 7 days.</p>
          <pre>{link}</pre>
        </div>
      )}

      {canWrite && (
        <>
          <h2>Invite someone</h2>
          <form className="card row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }} onSubmit={invite}>
            <label className="grow" style={{ minWidth: 220 }}>
              Email
              <input name="email" type="email" required placeholder="teammate@studio.com" />
            </label>
            <label>
              Role
              <select name="role" defaultValue="member">
                <option value="member">Member (read only)</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <button className="primary">Create invite link</button>
          </form>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}
