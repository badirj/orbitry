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
      <h1>API keys &amp; MCP</h1>
      <p className="muted">Give agents (Claude, Cursor, n8n…) scoped access. Keys are shown once; only a hash is stored.</p>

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
      <div className="list">
        {keys.length === 0 && <p className="muted">No keys yet.</p>}
        {keys.map((k) => (
          <div key={k.id} className="card row">
            <div className="grow">
              <strong>{k.name}</strong> <code className="muted">{k.prefix}…</code>
              <div className="muted">{k.scopes.join(', ')}</div>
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
            <div className="checks">
              {SCOPES.map((s) => (
                <label key={s}>
                  <input type="checkbox" name="scopes" value={s} defaultChecked={DEFAULT_SCOPES.has(s)} /> {s}
                </label>
              ))}
            </div>
            <button className="primary">Create key</button>
          </form>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}
