'use client';

import { use, useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api, fmt } from '@/lib/api';

interface Overview {
  window: { from: string; to: string; days: number };
  current: Record<string, number>;
  change: Record<string, number | null>;
  derived: { current: { roas: number | null; cac: number | null; trial_to_paid: number | null } };
}
interface Connection {
  id: string;
  appId: string | null;
  provider: string;
  name: string;
  status: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  webhookUrl: string | null;
}
interface Connector {
  id: string;
  name: string;
  description: string;
  docsUrl: string | null;
  scope: 'app' | 'workspace';
  supportsSync: boolean;
  credentialsSchema: { properties?: Record<string, { description?: string }>; required?: string[] };
}

const KPIS: { key: string; label: string; f: (v?: number) => string }[] = [
  { key: 'revenue', label: 'Revenue', f: fmt.usd },
  { key: 'spend', label: 'Ad spend', f: fmt.usd },
  { key: 'installs', label: 'Installs', f: fmt.num },
  { key: 'trials_started', label: 'Trials started', f: fmt.num },
  { key: 'trial_conversions', label: 'Trial conversions', f: fmt.num },
  { key: 'new_subscriptions', label: 'New subscriptions', f: fmt.num },
  { key: 'refunds', label: 'Refunds', f: fmt.num },
  { key: 'mrr', label: 'MRR', f: fmt.usd },
  { key: 'active_subscriptions', label: 'Active subscriptions', f: fmt.num },
];

export default function AppPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Shell>{(me) => <AppDetail id={id} canWrite={me.canWrite} />}</Shell>;
}

function AppDetail({ id, canWrite }: { id: string; canWrite: boolean }) {
  const [app, setApp] = useState<{ name: string } | null>(null);
  const [days, setDays] = useState(7);
  const [ov, setOv] = useState<Overview | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadConnections = () =>
    api<{ data: Connection[] }>('/connections').then((r) => setConnections(r.data.filter((c) => c.appId === id)));

  useEffect(() => {
    api(`/apps/${id}`).then(setApp).catch((e) => setError(e.message));
    api<{ data: Connector[] }>('/connectors').then((r) => setConnectors(r.data));
    loadConnections().catch(() => {});
  }, [id]);
  useEffect(() => {
    api<Overview>(`/apps/${id}/overview?days=${days}`).then(setOv).catch((e) => setError(e.message));
  }, [id, days]);

  async function sync(c: Connection) {
    try {
      await api(`/connections/${c.id}/sync`, { method: 'POST', body: {} });
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
    await loadConnections();
    setOv(await api<Overview>(`/apps/${id}/overview?days=${days}`));
  }

  return (
    <>
      <div className="row">
        <div className="grow">
          <h1>{app?.name ?? '…'}</h1>
          {ov && <p className="muted">{ov.window.from} → {ov.window.to}, compared with the previous {days} days</p>}
        </div>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 14, 30, 90].map((d) => (
            <option key={d} value={d}>Last {d} days</option>
          ))}
        </select>
      </div>

      <div className="grid" style={{ marginTop: 16 }}>
        {KPIS.map((k) => {
          const change = ov?.change[k.key];
          return (
            <div key={k.key} className="card kpi">
              <div className="label">{k.label}</div>
              <div className="value">{k.f(ov?.current[k.key])}</div>
              {change !== null && change !== undefined && (
                <div className={`delta ${change >= 0 ? 'up' : 'down'}`}>
                  {change >= 0 ? '▲' : '▼'} {fmt.pct(Math.abs(change))}
                </div>
              )}
            </div>
          );
        })}
        <div className="card kpi">
          <div className="label">ROAS</div>
          <div className="value">{fmt.ratio(ov?.derived.current.roas)}</div>
        </div>
        <div className="card kpi">
          <div className="label">Trial → paid</div>
          <div className="value">{fmt.pct(ov?.derived.current.trial_to_paid)}</div>
        </div>
      </div>

      <h2>Connections</h2>
      <div className="list">
        {connections.length === 0 && <p className="muted">Nothing connected yet.</p>}
        {connections.map((c) => (
          <div key={c.id} className="card">
            <div className="row">
              <strong className="grow">{c.name}</strong>
              <span className={`badge ${c.status}`}>{c.status}</span>
              <span className="muted">synced {fmt.date(c.lastSyncedAt)}</span>
              {canWrite && connectors.find((x) => x.id === c.provider)?.supportsSync && (
                <button onClick={() => sync(c)}>Sync now</button>
              )}
            </div>
            {c.lastError && <p className="error">{c.lastError}</p>}
            {c.webhookUrl && (
              <p className="muted" style={{ marginBottom: 0 }}>
                Webhook URL: <code>{c.webhookUrl}</code>
              </p>
            )}
          </div>
        ))}
      </div>

      {canWrite && <AddConnection appId={id} connectors={connectors} onAdded={loadConnections} />}
      {error && <p className="error">{error}</p>}
    </>
  );
}

function AddConnection({ appId, connectors, onAdded }: { appId: string; connectors: Connector[]; onAdded: () => void }) {
  const [provider, setProvider] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const connector = connectors.find((c) => c.id === (provider || connectors[0]?.id));
  if (!connector) return null;
  const fields = Object.entries(connector.credentialsSchema.properties ?? {});
  const required = new Set(connector.credentialsSchema.required ?? []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const values = Object.fromEntries(
      [...new FormData(formEl).entries()].filter(([, v]) => v !== '').map(([k, v]) => [k, String(v)]),
    );
    setBusy(true);
    try {
      await api('/connections', { method: 'POST', body: { provider: connector!.id, appId, credentials: values } });
      formEl.reset();
      setError(null);
      onAdded();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2>Connect a source</h2>
      <form className="stack card" onSubmit={submit}>
        <label>
          Source
          <select value={connector.id} onChange={(e) => setProvider(e.target.value)}>
            {connectors.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <p className="muted" style={{ margin: 0 }}>
          {connector.description}{' '}
          {connector.docsUrl && <a href={connector.docsUrl} target="_blank" rel="noreferrer">Docs</a>}
        </p>
        {fields.map(([name, f]) => (
          <label key={name}>
            {name}
            {!required.has(name) && <span className="muted"> (optional)</span>}
            <input name={name} type="password" autoComplete="off" required={required.has(name)} placeholder={f.description} />
          </label>
        ))}
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Checking…' : 'Connect'}</button>
      </form>
    </>
  );
}
