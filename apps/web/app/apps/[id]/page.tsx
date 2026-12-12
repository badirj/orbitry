'use client';

import { StoreSearch } from '@/components/StoreSearch';
import { fieldLabel, GUIDES } from '@/lib/connector-guides';
import { ArrowDown, ArrowUp, ArrowUpRight, Check, ChevronRight, Clock, Info, Lock, Plug, Plus } from 'lucide-react';
import { AppCover } from '@/components/AppBackdrop';
import { Fragment, use, useEffect, useState } from 'react';
import { CampaignAds } from '@/components/CampaignAds';
import { Shell } from '@/components/Shell';
import { api, fmt } from '@/lib/api';
import { AttributionPanel } from '@/components/AttributionPanel';
import { AppIcon, BrandLogo } from '@/components/Logo';
import { appsChanged, useApps, useCurrentApp } from '@/lib/current-app';
import { AnimatePresence, motion } from 'motion/react';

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
  category: string;
  supportsSync: boolean;
  credentialsSchema: JsonSchema;
  configSchema: JsonSchema;
}
interface JsonSchema {
  properties?: Record<string, { type?: string; description?: string; default?: unknown; items?: { type?: string } }>;
  required?: string[];
}
interface Campaign {
  id: string;
  provider: string;
  name: string;
  status: string;
  dailyBudget: number | null;
  performance: { spend: number; impressions: number; clicks: number; installs: number; cpi: number | null; ctr: number | null };
}

const KPIS: { key: string; label: string; f: (v?: number) => string }[] = [
  { key: 'revenue', label: 'Revenue', f: fmt.usd },
  { key: 'spend', label: 'Ad spend', f: fmt.usd },
  { key: 'installs', label: 'Store installs', f: fmt.num },
  { key: 'ad_installs', label: 'Ad-reported installs', f: fmt.num },
  { key: 'active_users', label: 'Daily active users', f: fmt.num },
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
  const [app, setApp] = useState<{ name: string; iconUrl: string | null; iosBundleId: string | null; androidPackage: string | null; iosAppStoreId: string | null } | null>(null);
  // Opening an app makes it the current one in the switcher.
  const { setAppId, appId: current } = useCurrentApp(useApps());
  useEffect(() => {
    if (current !== id) setAppId(id);
  }, [id]);
  const [days, setDays] = useState(7);
  const [ov, setOv] = useState<Overview | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [connLoaded, setConnLoaded] = useState(false);
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [rotating, setRotating] = useState<string | null>(null);
  const [openAds, setOpenAds] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  async function campaignAction(kind: string, params: Record<string, unknown>) {
    try {
      const r = await api<{ status: string; summary: string; policyNotes: string[]; error: string | null }>('/actions', {
        method: 'POST',
        body: { kind, params },
      });
      setActionMsg(
        r.status === 'executed'
          ? `Done: ${r.summary}`
          : r.status === 'pending'
            ? `Waiting for approval: ${r.summary}`
            : `${r.status}: ${r.error ?? r.policyNotes.join('; ')}`,
      );
      await loadCampaigns();
    } catch (e) {
      setActionMsg((e as Error).message);
    }
  }
  const [error, setError] = useState<string | null>(null);

  const loadConnections = () =>
    api<{ data: Connection[] }>('/connections').then((r) => (setConnections(r.data.filter((c) => c.appId === id)), setConnLoaded(true)));

  useEffect(() => {
    api(`/apps/${id}`).then(setApp).catch((e) => setError(e.message));
    api<{ data: Connector[] }>('/connectors').then((r) => setConnectors(r.data));
    loadConnections().catch(() => {});
  }, [id]);
  const loadCampaigns = () =>
    api<{ data: Campaign[] }>(`/campaigns?appId=${id}&days=${days}`).then((r) => setCampaigns(r.data));
  useEffect(() => {
    api<Overview>(`/apps/${id}/overview?days=${days}`).then(setOv).catch((e) => setError(e.message));
    loadCampaigns().catch(() => {});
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
    await loadCampaigns().catch(() => {});
  }

  return (
    <>
      <div className="app-hero card">
        {app && <AppCover app={{ ...app, id }} />}
        <div className="grow" style={{ position: 'relative' }}>
          <div className="row" style={{ gap: 16 }}>
            {app && <AppIcon src={app.iconUrl} name={app.name} size={64} />}
            <div>
              <h1 style={{ margin: 0, fontSize: 26 }}>{app?.name ?? '…'}</h1>
              {app && (
                <StoreLinks
                  app={app}
                  canWrite={canWrite}
                  onAdd={(patch) => api(`/apps/${id}`, { method: 'PATCH', body: patch }).then((a) => (setApp(a as typeof app), appsChanged()))}
                />
              )}
            </div>
          </div>
          {ov && <p className="muted" style={{ margin: '14px 0 0', fontSize: 12.5 }}>{ov.window.from} – {ov.window.to}, compared with the previous {days} days</p>}
        </div>
        <select style={{ position: 'relative', alignSelf: 'flex-start' }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 14, 30, 90].map((d) => (
            <option key={d} value={d}>Last {d} days</option>
          ))}
        </select>
      </div>

      {connLoaded && connections.length === 0 && (
        <motion.div className="card no-data" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <span className="empty-icon"><Plug size={18} /></span>
          <div className="grow">
            <b>No data sources yet</b>
            <p className="muted" style={{ margin: '3px 0 0', fontSize: 13 }}>
              Ratings, keyword ranks, listing changes and competitors already work from the public store pages. For downloads connect {app?.androidPackage && !app.iosAppStoreId ? 'Google Play' : app?.androidPackage ? 'App Store Connect and Google Play' : 'App Store Connect'}; for revenue and subscriptions connect RevenueCat.
            </p>
          </div>
          {canWrite && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {(app?.iosAppStoreId || !app?.androidPackage) && <a className="button" href={`?connect=app-store-connect#connect`}><BrandLogo id="app-store-connect" size={18} /> App Store Connect</a>}
              {app?.androidPackage && <a className="button" href={`?connect=google-play#connect`}><BrandLogo id="google-play" size={18} /> Google Play</a>}
              <a className="button primary" href={`?connect=revenuecat#connect`}><BrandLogo id="revenuecat" size={18} /> RevenueCat</a>
            </div>
          )}
        </motion.div>
      )}
      <div className="grid" style={{ marginTop: 16 }}>
        {KPIS.map((k) => {
          const change = ov?.change[k.key];
          return (
            <div key={k.key} className="card kpi">
              <div className="label">{k.label}</div>
              <div className="value">{k.f(ov?.current[k.key])}</div>
              {change !== null && change !== undefined && (
                <div className={`delta ${change >= 0 ? 'up' : 'down'}`}>
                  {change >= 0 ? <ArrowUp size={12} className="ico" /> : <ArrowDown size={12} className="ico" />} {fmt.pct(Math.abs(change))}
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
          <div className="label">Trial to paid</div>
          <div className="value">{fmt.pct(ov?.derived.current.trial_to_paid)}</div>
        </div>
      </div>

      {campaigns.length > 0 && (
        <>
          <h2>Campaigns</h2>
          {actionMsg && <p className="muted">{actionMsg}</p>}
          <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th className="n">Daily budget</th>
                  <th className="n">Spend</th>
                  <th className="n">Installs</th>
                  <th className="n">CPI</th>
                  <th className="n">CTR</th>
                  {canWrite && <th />}
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => (
                  <Fragment key={c.id}>
                  <tr>
                    <td>
                      <button className="ghost expand" aria-label={`Ads in ${c.name}`} aria-expanded={openAds === c.id} onClick={() => setOpenAds(openAds === c.id ? null : c.id)}>
                        <ChevronRight size={14} className={`caret-r ${openAds === c.id ? 'open' : ''}`} />
                      </button>
                      <span style={{ display: "inline-flex", verticalAlign: "middle", marginRight: 8 }}><BrandLogo id={c.provider} size={20} /></span>{c.name}
                    </td>
                    <td>
                      <span className={`badge ${c.status === 'active' ? 'active' : ''}`}>{c.status}</span>
                    </td>
                    <td className="n">{fmt.usd(c.dailyBudget)}</td>
                    <td className="n">{fmt.usd(c.performance.spend)}</td>
                    <td className="n">{fmt.num(c.performance.installs)}</td>
                    <td className="n">{c.performance.cpi === null ? '–' : `${c.performance.cpi.toFixed(2)}`}</td>
                    <td className="n">{fmt.pct(c.performance.ctr)}</td>
                    {canWrite && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button onClick={() => campaignAction(c.status === 'active' ? 'campaign.pause' : 'campaign.resume', { campaignId: c.id })}>
                          {c.status === 'active' ? 'Pause' : 'Resume'}
                        </button>{' '}
                        <button
                          onClick={() => {
                            const v = prompt(`New daily budget (USD) for "${c.name}"`, String(c.dailyBudget ?? ''));
                            if (v) campaignAction('campaign.set_budget', { campaignId: c.id, dailyBudgetUsd: Number(v) });
                          }}
                        >
                          Budget
                        </button>
                      </td>
                    )}
                  </tr>
                  {openAds === c.id && (
                    <tr className="ads-tr">
                      <td colSpan={canWrite ? 8 : 7}>
                        <CampaignAds campaignId={c.id} days={days} canWrite={canWrite} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2>Connections</h2>
      <div className="list">
        {connections.length === 0 && <p className="muted">Nothing connected yet.</p>}
        {connections.map((c) => (
          <div key={c.id} className="card">
            <div className="row">
              <BrandLogo id={c.provider} size={34} />
              <div className="grow" style={{ minWidth: 0 }}>
                <strong>{c.name}</strong>
                <div className="muted" style={{ fontSize: 12 }}>{connectors.find((x) => x.id === c.provider)?.name ?? c.provider}</div>
              </div>
              <span className={`badge ${c.status}`}>{c.status}</span>
              <span className="muted">synced {fmt.date(c.lastSyncedAt)}</span>
              {canWrite && connectors.find((x) => x.id === c.provider)?.supportsSync && c.status !== 'paused' && (
                <button onClick={() => sync(c)}>Sync now</button>
              )}
              {canWrite && (
                <button
                  onClick={async () => {
                    await api(`/connections/${c.id}`, { method: 'PATCH', body: { status: c.status === 'paused' ? 'active' : 'paused' } });
                    await loadConnections();
                  }}
                >
                  {c.status === 'paused' ? 'Resume' : 'Pause'}
                </button>
              )}
              {canWrite && (
                <button onClick={() => setRotating(rotating === c.id ? null : c.id)}>Update credentials</button>
              )}
            </div>
            {c.lastError && <p className="error">{c.lastError}</p>}
            {rotating === c.id && (
              <RotateForm
                connection={c}
                connector={connectors.find((x) => x.id === c.provider)}
                onDone={async () => {
                  setRotating(null);
                  await loadConnections();
                }}
              />
            )}
            {c.webhookUrl && (
              <p className="muted" style={{ marginBottom: 0 }}>
                Webhook URL: <code>{c.webhookUrl}</code>
              </p>
            )}
          </div>
        ))}
      </div>

      {canWrite && <AddConnection appId={id} app={app} connectors={connectors} onAdded={loadConnections} />}
      <AttributionPanel appId={id} canWrite={canWrite} />
      {error && <p className="error">{error}</p>}
    </>
  );
}

/** Config values Orbitry already knows from the app record. */
/** Store chips under the app name; the missing store can be added in place. */
function StoreLinks({ app, canWrite, onAdd }: { app: { name: string; iosAppStoreId: string | null; androidPackage: string | null; iosBundleId: string | null }; canWrite: boolean; onAdd: (patch: Record<string, string>) => Promise<unknown> }) {
  const [adding, setAdding] = useState<'ios' | 'android' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <>
      <div className="store-chips">
        {app.iosAppStoreId ? (
          <a className="store-chip" href={`https://apps.apple.com/app/id${app.iosAppStoreId}`} target="_blank" rel="noreferrer">
            <BrandLogo id="app-store-connect" size={18} /> App Store <ArrowUpRight size={12} />
          </a>
        ) : app.iosBundleId ? (
          <span className="store-chip"><BrandLogo id="app-store-connect" size={18} /> {app.iosBundleId}</span>
        ) : null}
        {app.androidPackage && (
          <a className="store-chip" href={`https://play.google.com/store/apps/details?id=${app.androidPackage}`} target="_blank" rel="noreferrer">
            <BrandLogo id="google-play" size={18} /> Google Play <ArrowUpRight size={12} />
          </a>
        )}
        {canWrite && !app.iosAppStoreId && (
          <button className="store-chip add" onClick={() => setAdding(adding === 'ios' ? null : 'ios')}><Plus size={12} /> App Store</button>
        )}
        {canWrite && !app.androidPackage && (
          <button className="store-chip add" onClick={() => setAdding(adding === 'android' ? null : 'android')}><Plus size={12} /> Google Play</button>
        )}
      </div>
      <AnimatePresence>
        {adding && (
          <motion.div className="store-add" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            <StoreSearch
              store={adding}
              initial={app.name}
              picking={busy}
              onPick={async (h) => {
                setBusy(h.key);
                try {
                  await onAdd(adding === 'ios' ? { iosAppStoreId: h.key } : { androidPackage: h.key });
                  setAdding(null);
                } finally {
                  setBusy(null);
                }
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function knownConfig(provider: string, app: { iosAppStoreId: string | null; androidPackage: string | null } | null): Record<string, string> {
  if (!app) return {};
  if (provider === 'google-play' && app.androidPackage) return { packageName: app.androidPackage };
  if (provider === 'app-store-connect' && app.iosAppStoreId) return { appleId: app.iosAppStoreId };
  if (provider === 'appsflyer') return app.iosAppStoreId ? { appId: `id${app.iosAppStoreId}` } : app.androidPackage ? { appId: app.androidPackage } : {};
  return {};
}

function AddConnection({ appId, app, connectors, onAdded }: { appId: string; app: { iosAppStoreId: string | null; androidPackage: string | null } | null; connectors: Connector[]; onAdded: () => void }) {
  const [provider, setProvider] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // ?connect=google-ads (from onboarding or the Connectors page) opens that form.
  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get('connect');
    if (want && connectors.some((c) => c.id === want)) {
      setProvider(want);
      setTimeout(() => document.getElementById('connect')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
    }
  }, [connectors.length]);
  const options = connectors.filter((c) => c.scope === 'app');
  const connector = options.find((c) => c.id === provider);
  const picker = (
    <div className="logo-grid">
      {options.map((c) => (
        <motion.button type="button" key={c.id} className={`logo-tile ${c.id === provider ? 'on' : ''}`} onClick={() => setProvider(c.id === provider ? '' : c.id)} whileTap={{ scale: 0.97 }}>
          <BrandLogo id={c.id} size={34} />
          <span>{c.name}</span>
        </motion.button>
      ))}
    </div>
  );
  if (!connector)
    return (
      <>
        <h2 id="connect">Connect a source</h2>
        {picker}
      </>
    );
  const fields = Object.entries(connector.credentialsSchema.properties ?? {});
  const required = new Set(connector.credentialsSchema.required ?? []);
  const configFields = Object.entries(connector.configSchema.properties ?? {});
  const configRequired = new Set(connector.configSchema.required ?? []);
  const known = knownConfig(connector.id, app);
  const guide = GUIDES[connector.id];

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const fd = new FormData(formEl);
    const credentials: Record<string, string> = {};
    const config: Record<string, unknown> = {};
    for (const [name] of fields) {
      const v = String(fd.get(`cred.${name}`) ?? '');
      if (v) credentials[name] = v;
    }
    for (const [name, f] of configFields) {
      const v = fd.get(`cfg.${name}`);
      if (f.type === 'boolean') config[name] = v === 'on';
      else if (v === null || v === '') continue;
      else if (f.type === 'number' || f.type === 'integer') config[name] = Number(v);
      else if (f.type === 'array') config[name] = String(v).split(',').map((x) => x.trim()).filter(Boolean);
      else config[name] = String(v);
    }
    setBusy(true);
    try {
      await api('/connections', { method: 'POST', body: { provider: connector!.id, appId, credentials, config } });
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
      <h2 id="connect">Connect a source</h2>
      {picker}
      <div className={`connect-wrap ${guide ? 'with-guide' : ''}`}>
      <motion.form key={connector.id} className="stack card" onSubmit={submit} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
        <div className="row" style={{ gap: 12 }}>
          <BrandLogo id={connector.id} size={40} />
          <strong style={{ fontSize: 15 }}>{connector.name}</strong>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          {connector.description}{' '}
          {connector.docsUrl && <a href={connector.docsUrl} target="_blank" rel="noreferrer">Docs</a>}
        </p>
        {fields.map(([name, f]) => (
          <label key={name}>
            <span className="field-name">{fieldLabel(name)}{!required.has(name) && <span className="muted"> (optional)</span>}</span>
            {/key$|json$/i.test(name) && !/^api/i.test(name) ? (
              <textarea
                name={`cred.${name}`}
                rows={4}
                spellCheck={false}
                autoComplete="off"
                required={required.has(name)}
              />
            ) : (
              <input name={`cred.${name}`} type="password" autoComplete="off" required={required.has(name)} />
            )}
            {f.description && <span className="field-hint">{f.description}</span>}
          </label>
        ))}
        {configFields.map(([name, f]) =>
          f.type === 'boolean' ? (
            <label key={name} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <input name={`cfg.${name}`} type="checkbox" defaultChecked={f.default === true} /> {f.description ?? name}
            </label>
          ) : (
            <label key={name}>
              <span className="field-name">{fieldLabel(name)}{!configRequired.has(name) && <span className="muted"> (optional)</span>}</span>
              <input
                name={`cfg.${name}`}
                type={f.type === 'number' ? 'number' : 'text'}
                step="any"
                required={configRequired.has(name)}
                defaultValue={known[name] ?? (Array.isArray(f.default) ? f.default.join(', ') : typeof f.default === 'string' ? f.default : undefined)}
              />
              {f.description && <span className="field-hint">{known[name] ? `Filled in from this app. ${f.description}` : f.description}</span>}
            </label>
          ),
        )}
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Checking…' : `Connect ${connector.name}`}</button>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}><Lock size={11} className="ico" /> Keys are encrypted at rest and only used to read data. Orbitry asks before it changes anything.</p>
      </motion.form>
      {guide && (
        <motion.aside key={`g-${connector.id}`} className="card guide" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0, transition: { delay: 0.08 } }}>
          <div className="row" style={{ gap: 8 }}>
            <b className="grow">How to connect</b>
            <span className="muted" style={{ fontSize: 12 }}><Clock size={12} className="ico" /> about {guide.minutes} min</span>
          </div>
          <ol className="guide-steps">
            {guide.steps.map((st, i) => <li key={i}>{st}</li>)}
          </ol>
          <div className="field-label" style={{ marginTop: 6 }}>You get</div>
          <ul className="guide-gives">
            {guide.gives.map((g) => <li key={g}><Check size={13} /> {g}</li>)}
          </ul>
          {guide.note && <div className="guide-note"><Info size={14} /> <span>{guide.note}</span></div>}
          {connector.docsUrl && <a className="link-arrow" href={connector.docsUrl} target="_blank" rel="noreferrer">{connector.name} docs <ArrowUpRight size={13} /></a>}
        </motion.aside>
      )}
      </div>
    </>
  );
}

function RotateForm({ connection, connector, onDone }: { connection: Connection; connector?: Connector; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!connector) return null;
  const fields = Object.entries(connector.credentialsSchema.properties ?? {});
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const credentials = Object.fromEntries(fields.map(([n]) => [n, String(fd.get(n) ?? '')]).filter(([, v]) => v !== ''));
    if (!Object.keys(credentials).length) return setError('Fill at least one field');
    setBusy(true);
    try {
      await api(`/connections/${connection.id}`, { method: 'PATCH', body: { credentials } });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="stack" style={{ marginTop: 12 }} onSubmit={submit}>
      <p className="muted" style={{ margin: 0 }}>Only the fields you fill are replaced. The new values are checked with {connector.name} first.</p>
      {fields.map(([name, f]) => (
        <label key={name}>
          {name}
          {/key$|json$/i.test(name) && !/^api/i.test(name) ? (
            <textarea name={name} rows={3} spellCheck={false} placeholder={f.description} />
          ) : (
            <input name={name} type="password" autoComplete="off" placeholder={f.description} />
          )}
        </label>
      ))}
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Checking…' : 'Save credentials'}</button>
    </form>
  );
}
