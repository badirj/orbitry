'use client';

import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api, fmt } from '@/lib/api';

const SCOPES = [
  'apps:read', 'metrics:read', 'campaigns:read', 'reviews:read', 'content:read', 'intel:read', 'connections:read', 'audit:read',
  'apps:write', 'campaigns:write', 'reviews:write', 'content:write', 'intel:write', 'connections:write', 'sync:run',
];
const DEFAULT_SCOPES = new Set(['apps:read', 'metrics:read', 'campaigns:read', 'reviews:read', 'content:read', 'intel:read', 'connections:read']);

interface Key {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  appIds: string[] | null;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export default function ApiKeysPage() {
  return <Shell>{(me) => <Keys canWrite={me.canWrite} />}</Shell>;
}

function Keys({ canWrite }: { canWrite: boolean }) {
  const [keys, setKeys] = useState<Key[]>([]);
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ data: Key[] }>('/api-keys').then((r) => setKeys(r.data));
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const fd = new FormData(formEl);
    try {
      const res = await api<{ key: string }>('/api-keys', {
        method: 'POST',
        body: { name: fd.get('name'), scopes: fd.getAll('scopes') },
      });
      setCreated(res.key);
      setError(null);
      formEl.reset();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function revoke(id: string) {
    if (!confirm('Revoke this key? Agents using it will lose access immediately.')) return;
    await api(`/api-keys/${id}`, { method: 'DELETE' });
    await load();
  }

  const origin = typeof window !== 'undefined' ? window.location.origin.replace(':3000', ':4000') : '';
  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        orbitry: { type: 'http', url: `${origin}/mcp`, headers: { Authorization: `Bearer ${created ?? 'orb_…'}` } },
      },
    },
    null,
    2,
  );

  return (
    <>
      <h1>API keys</h1>
      <p className="muted">Scoped keys for the REST API, n8n and MCP clients. Keys are shown once; only a hash is stored. To connect Claude or Cursor step by step, use AI agents.</p>

      {created && (
        <div className="card" style={{ marginTop: 16 }}>
          <strong>Your new key</strong>
          <p className="muted">Copy it now, it will not be shown again.</p>
          <pre>{created}</pre>
        </div>
      )}

      <h2>Connect an agent over MCP</h2>
      <p className="muted">
        Streamable HTTP endpoint at <code>{origin}/mcp</code>. Example client config:
      </p>
      <pre>{mcpConfig}</pre>
      <p className="muted">
        Claude Code: <code>claude mcp add --transport http orbitry {origin}/mcp --header &quot;Authorization: Bearer orb_…&quot;</code>
      </p>

      <h2>Active keys</h2>
      {keys.length === 0 && <p className="muted">No keys yet.</p>}
      <div className={keys.length ? 'rows' : ''}>
        {keys.map((k) => (
          <div key={k.id} className="r">
            <div className="grow" style={{ minWidth: 0 }}>
              <strong>{k.name}</strong> <code className="muted">{k.prefix}…</code>
              <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                {k.scopes.map((s) => <span key={s} className={`badge ${s.endsWith(':write') ? 'pending' : ''}`}>{s}</span>)}
              </div>
            </div>
            <span className="muted">last used {fmt.date(k.lastUsedAt)}</span>
            {canWrite && <button onClick={() => revoke(k.id)}>Revoke</button>}
          </div>
        ))}
      </div>

      {canWrite && (
        <>
          <h2>Create a key</h2>
          <form className="stack card" onSubmit={create}>
            <label>
              Name
              <input name="name" required placeholder="Claude growth agent" />
            </label>
            {(['read', 'write', 'run'] as const).map((kind) => {
              const list = SCOPES.filter((s) => (kind === 'run' ? !s.includes(':read') && !s.includes(':write') : s.endsWith(`:${kind}`)));
              if (!list.length) return null;
              return (
                <div key={kind}>
                  <div className="field-label" style={{ marginBottom: 6 }}>{kind === 'read' ? 'Read' : kind === 'write' ? 'Write (goes through guardrails)' : 'Run'}</div>
                  <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                    {list.map((s) => (
                      <label key={s} className="scope-chip">
                        <input type="checkbox" name="scopes" value={s} defaultChecked={DEFAULT_SCOPES.has(s)} />
                        <span>{s.split(':')[0]}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
            <button className="primary">Create key</button>
          </form>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}
