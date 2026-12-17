'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface App { iosTeamId: string | null; androidCertSha256: string[] }
interface Sdk { ingestKey: string; endpoint: string; ios: { infoPlist: Record<string, string>; associatedDomain: string; universalLinksReady: boolean }; android: { appLinksReady: boolean } }
interface Link { id: string; name: string; slug: string; source: string; campaign: string; deepLinkPath: string | null; clicks: number; url: string }
interface Install { id: string; platform: string; matchType: string; source: string; campaign: string; country: string | null; createdAt: string }

/** MMP-lite: SDK key, deep-link setup, tracking links and recent attributed installs. */
export function AttributionPanel({ appId, canWrite }: { appId: string; canWrite: boolean }) {
  const [app, setApp] = useState<App | null>(null);
  const [sdk, setSdk] = useState<Sdk | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [installs, setInstalls] = useState<Install[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setApp(await api<App>(`/apps/${appId}`));
    setLinks((await api<{ data: Link[] }>(`/links?appId=${appId}`)).data);
    setInstalls((await api<{ data: Install[] }>(`/apps/${appId}/installs`)).data);
    if (canWrite) setSdk(await api<Sdk>(`/apps/${appId}/sdk`));
  };
  useEffect(() => {
    load().catch((e) => setError((e as Error).message));
  }, [appId]);

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
      setError(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function saveDeepLinks(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const certs = String(fd.get('certs') ?? '').split(/[\s,]+/).filter(Boolean);
    run(() => api(`/apps/${appId}`, { method: 'PATCH', body: { iosTeamId: String(fd.get('team') || '') || null, androidCertSha256: certs } }));
  }

  function createLink(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const opt = (k: string) => String(fd.get(k) ?? '').trim() || undefined;
    run(async () => {
      await api('/links', { method: 'POST', body: { appId, name: fd.get('name'), source: fd.get('source'), campaign: opt('campaign') ?? '', slug: opt('slug'), deepLinkPath: opt('path') } });
      form.reset();
    });
  }

  if (!app) return error ? <p className="error">{error}</p> : null;
  return (
    <>
      <h2>Attribution</h2>
      {error && <p className="error">{error}</p>}
      {sdk && (
        <div className="card stack">
          <div>
            SDK ingest key <code>{sdk.ingestKey}</code>{' '}
            <button onClick={() => confirm('Rotate the key? Shipped app versions stop reporting installs.') && run(() => api(`/apps/${appId}/sdk/rotate`, { method: 'POST' }))}>Rotate</button>
          </div>
          <div className="muted">
            iOS Info.plist <code>NSAdvertisingAttributionReportEndpoint</code> = <code>{sdk.ios.infoPlist.NSAdvertisingAttributionReportEndpoint}</code>, associated domain <code>{sdk.ios.associatedDomain}</code>.
            Universal links {sdk.ios.universalLinksReady ? 'ready' : 'need the Apple team id and bundle id'}; Android App Links {sdk.android.appLinksReady ? 'ready' : 'need the package and a signing certificate SHA-256'}.
          </div>
          <form className="row" style={{ gap: 8, alignItems: 'end' }} onSubmit={saveDeepLinks}>
            <label>Apple team id<input name="team" defaultValue={app.iosTeamId ?? ''} placeholder="ABCDE12345" /></label>
            <label style={{ flex: 1 }}>Android cert SHA-256<input name="certs" defaultValue={app.androidCertSha256.join(' ')} placeholder="AB:CD:…" /></label>
            <button>Save</button>
          </form>
        </div>
      )}

      <h3>Links</h3>
      {links.length > 0 && (
        <table>
          <thead>
            <tr><th>Name</th><th>URL</th><th>Source</th><th>Deep link</th><th>Clicks</th>{canWrite && <th />}</tr>
          </thead>
          <tbody>
            {links.map((l) => (
              <tr key={l.id}>
                <td>{l.name}</td>
                <td><code>{l.url}</code></td>
                <td>{l.source}{l.campaign && ` / ${l.campaign}`}</td>
                <td>{l.deepLinkPath ?? '—'}</td>
                <td>{l.clicks}</td>
                {canWrite && <td><button onClick={() => confirm(`Delete ${l.url}? People who tap it after this get an error.`) && run(() => api(`/links/${l.id}`, { method: 'DELETE' }))}>Delete</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {canWrite && (
        <form className="row" style={{ gap: 8, alignItems: 'end', flexWrap: 'wrap' }} onSubmit={createLink}>
          <label>Name<input name="name" required placeholder="TikTok bio" /></label>
          <label>Source<input name="source" required placeholder="tiktok_bio" /></label>
          <label>Campaign<input name="campaign" placeholder="launch" /></label>
          <label>Slug<input name="slug" placeholder="auto" /></label>
          <label>Deep link path<input name="path" placeholder="/paywall?offer=launch" /></label>
          <button className="primary">Create link</button>
        </form>
      )}

      <h3>Recent installs</h3>
      {installs.length === 0 ? (
        <p className="muted">No SDK installs yet.</p>
      ) : (
        <table>
          <thead>
            <tr><th>When</th><th>Platform</th><th>Match</th><th>Source</th><th>Campaign</th><th>Country</th></tr>
          </thead>
          <tbody>
            {installs.slice(0, 20).map((i) => (
              <tr key={i.id}>
                <td>{new Date(i.createdAt).toLocaleString('en-US')}</td>
                <td>{i.platform}</td>
                <td><span className="badge">{i.matchType}</span></td>
                <td>{i.source}</td>
                <td>{i.campaign || '—'}</td>
                <td>{i.country ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
