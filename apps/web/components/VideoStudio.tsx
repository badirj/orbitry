'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface Template { id: string; name: string; description: string; assetProps: Record<string, string[]> }
interface Render { id: string; template: string; status: string; progress: number; assetId: string | null; error: string | null; props: Record<string, unknown> }
interface Asset { id: string; name: string; kind: 'video' | 'image' }

/** Render template videos (with up to 10 hook variants) into the asset library. */
export function VideoStudio({ assets, onDone }: { assets: Asset[]; onDone: () => void }) {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [renders, setRenders] = useState<Render[]>([]);
  const [tpl, setTpl] = useState('app-promo');
  const [error, setError] = useState<string | null>(null);

  const loadRenders = () => api<{ data: Render[] }>('/video/renders').then((r) => setRenders(r.data));
  useEffect(() => {
    api<{ data: Template[] }>('/video/templates').then((r) => setTemplates(r.data));
    loadRenders().catch(() => {});
  }, []);
  const active = renders.some((r) => r.status === 'queued' || r.status === 'rendering');
  useEffect(() => {
    if (!active) return;
    const id = setInterval(async () => {
      await loadRenders();
    }, 3000);
    return () => clearInterval(id);
  }, [active]);
  useEffect(() => {
    if (!active && renders.length) onDone();
  }, [active]);

  if (!templates) return null;
  if (!templates.length) {
    return <p className="muted">Video templates are off on this server. Set ORBITRY_VIDEO=remotion to enable them (Remotion has its own license).</p>;
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const lines = (name: string) => String(fd.get(name) ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
    const props: Record<string, unknown> = { appName: fd.get('appName'), cta: fd.get('cta') || undefined, format: fd.get('format') };
    const assetsMap: Record<string, string> = {};
    if (fd.get('media')) assetsMap.mediaUrl = String(fd.get('media'));
    if (fd.get('icon')) assetsMap.iconUrl = String(fd.get('icon'));
    let variants: Record<string, unknown>[] = [];
    if (tpl === 'app-promo') {
      props.features = lines('features');
      variants = lines('hooks').map((hook) => ({ hook }));
    } else {
      variants = lines('quotes').map((quote) => ({ quote }));
      props.author = fd.get('author') || undefined;
    }
    try {
      await api('/video/renders', { method: 'POST', body: { template: tpl, props, assets: assetsMap, variants } });
      setError(null);
      await loadRenders();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const t = templates.find((x) => x.id === tpl)!;
  return (
    <>
      <form className="stack card" onSubmit={submit}>
        <label>
          Template
          <select value={tpl} onChange={(e) => setTpl(e.target.value)}>
            {templates.map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
          </select>
        </label>
        <p className="muted" style={{ margin: 0 }}>{t.description}</p>
        <label>App name<input name="appName" required maxLength={40} /></label>
        {tpl === 'app-promo' ? (
          <>
            <label>Hooks, one per line (each becomes its own video)<textarea name="hooks" rows={3} required placeholder={'Stop breaking streaks\nYour streak, your rules'} /></label>
            <label>Features, one per line (max 4)<textarea name="features" rows={3} required /></label>
            <label>
              Screen recording or screenshot
              <select name="media" defaultValue="">
                <option value="">None</option>
                {assets.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.kind})</option>)}
              </select>
            </label>
          </>
        ) : (
          <>
            <label>Quotes, one per line (each becomes its own video)<textarea name="quotes" rows={3} required /></label>
            <label>Author<input name="author" placeholder="App Store review" /></label>
          </>
        )}
        <label>
          App icon
          <select name="icon" defaultValue="">
            <option value="">None</option>
            {assets.filter((a) => a.kind === 'image').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <div className="row" style={{ gap: 8 }}>
          <label>CTA<input name="cta" placeholder="Download free" maxLength={40} /></label>
          <label>
            Format
            <select name="format" defaultValue="vertical">
              <option value="vertical">Vertical 9:16</option>
              <option value="square">Square 1:1</option>
              <option value="landscape">Landscape 16:9</option>
            </select>
          </label>
        </div>
        {error && <p className="error">{error}</p>}
        <button className="primary">Render</button>
      </form>
      {renders.length > 0 && (
        <ul>
          {renders.slice(0, 10).map((r) => (
            <li key={r.id}>
              {r.template} · {String(r.props.hook ?? r.props.quote ?? '').slice(0, 40)} · <span className="badge">{r.status}</span>
              {r.status === 'rendering' && ` ${Math.round(r.progress * 100)}%`}
              {r.error && <span className="error"> {r.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
