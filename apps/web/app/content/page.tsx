'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { AiComposer } from '@/components/AiComposer';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { VideoStudio } from '@/components/VideoStudio';

interface Asset { id: string; name: string; kind: 'video' | 'image'; size: number; createdAt: string }
interface Target { id: string; provider: string; connectionId: string; status: string; url: string | null; error: string | null; metrics: { views?: number | null; likes?: number | null; comments?: number | null } | null }
interface Post { id: string; appId: string | null; title: string | null; caption: string; status: string; scheduledAt: string | null; createdAt: string; targets: Target[] }
interface Connection { id: string; name: string; provider: string; status: string }
interface Connector { id: string; capabilities: string[] }

export default function ContentPage() {
  return <Shell>{(me) => <Content canWrite={me.canWrite} />}</Shell>;
}

function Content({ canWrite }: { canWrite: boolean }) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [channels, setChannels] = useState<Connection[]>([]);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [caption, setCaption] = useState('');
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [flash, setFlash] = useState(0);

  const load = async () => {
    const [a, p, c, k] = await Promise.all([
      api<{ data: Asset[] }>('/assets'),
      api<{ data: Post[] }>('/posts'),
      api<{ data: Connection[] }>('/connections'),
      api<{ data: Connector[] }>('/connectors'),
    ]);
    const publishers = new Set(k.data.filter((x) => x.capabilities.includes('publish:content')).map((x) => x.id));
    setAssets(a.data);
    setPosts(p.data);
    setChannels(c.data.filter((x) => publishers.has(x.provider)));
  };
  useEffect(() => {
    load().catch((e) => toast('err', e.message));
  }, []);

  async function run(fn: () => Promise<string | void>) {
    setBusy(true);
    try {
      const m = await fn();
      if (m) toast('ok', m);
      await load();
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await run(async () => {
      const form = new FormData();
      form.append('file', file);
      // Multipart: bypass the JSON helper but keep the CSRF header.
      const res = await fetch('/api/v1/assets', { method: 'POST', body: form, headers: { 'x-orbitry-client': 'web' }, credentials: 'include' });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? `Upload failed (${res.status})`);
      e.target.value = '';
      return `Uploaded ${file.name}`;
    });
  }

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const targets = picked.map((connectionId) => ({ connectionId }));
    if (!targets.length) return toast('err', 'Pick at least one channel');
    const when = String(fd.get('when') || '');
    await run(async () => {
      const post = await api<Post>('/posts', {
        method: 'POST',
        body: { assetId: fd.get('assetId') || undefined, title: title || undefined, caption, targets },
      });
      setCaption('');
      setTitle('');
      if (fd.get('publish') !== 'on') return 'Draft saved';
      const r = await api<{ status: string }>(`/posts/${post.id}/publish`, {
        method: 'POST',
        body: { scheduledAt: when ? new Date(when).toISOString() : undefined },
      });
      form.reset();
      return r.status === 'pending' ? 'Waiting for approval' : when ? 'Scheduled' : 'Publishing';
    });
  }

  return (
    <>
      <h1>Content</h1>
      <p className="muted">Upload a video once, publish it to YouTube, Instagram, TikTok and anything Postiz reaches.</p>

      {canWrite && (
        <>
          <h2>New post</h2>
          {!channels.length ? (
            <p className="muted">Connect YouTube, Instagram, TikTok (posting) or Postiz on an app page first.</p>
          ) : (
            <motion.form className="stack card" onSubmit={create} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <label>
                Media
                <select name="assetId" defaultValue="">
                  <option value="">None (text post, Postiz only)</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.kind} · {(a.size / 1048576).toFixed(1)} MB
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Upload new media (MP4, MOV, JPEG, PNG, WebP)
                <input type="file" accept="video/mp4,video/quicktime,image/jpeg,image/png,image/webp" onChange={uploadFile} disabled={busy} />
              </label>
              <fieldset className="stack" style={{ border: 0, padding: 0 }}>
                Channels
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {channels.map((c) => {
                    const on = picked.includes(c.id);
                    return (
                      <motion.button
                        type="button"
                        key={c.id}
                        className={`chip ${on ? 'on' : ''}`}
                        whileTap={{ scale: 0.94 }}
                        onClick={() => setPicked((x) => (on ? x.filter((y) => y !== c.id) : [...x, c.id]))}
                      >
                        {on && <motion.span className="chip-pill" layoutId={`ch-${c.id}`} initial={{ opacity: 0 }} animate={{ opacity: 0.9 }} />}
                        <span style={{ position: 'relative' }}>{on ? '✓ ' : ''}{c.name} · {c.provider}</span>
                      </motion.button>
                    );
                  })}
                </div>
              </fieldset>
              <AiComposer
                platforms={[...new Set(channels.filter((c) => picked.includes(c.id)).map((c) => c.provider))]}
                onUse={(text, hook) => {
                  setCaption(text);
                  setFlash((f) => f + 1);
                  if (!title) setTitle(hook.slice(0, 100));
                }}
              />
              <label>Title (YouTube)<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} /></label>
              <label>
                <span className="row">
                  <span className="grow">Caption</span>
                  <AnimatePresence mode="wait">
                    <motion.span key={caption.length > 2000 ? 'warn' : 'ok'} className={caption.length > 2000 ? 'down' : 'muted'} style={{ fontSize: 11 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                      {caption.length}/2200
                    </motion.span>
                  </AnimatePresence>
                </span>
                <motion.textarea key={flash} initial={flash ? { backgroundColor: 'rgba(124,108,255,0.18)' } : false} animate={{ backgroundColor: 'rgba(0,0,0,0)' }} transition={{ duration: 1.2 }} value={caption} onChange={(e) => setCaption(e.target.value)} rows={5} maxLength={2200} />
              </label>
              <label className="row" style={{ gap: 6 }}>
                <input type="checkbox" name="publish" defaultChecked /> Publish after saving
              </label>
              <label>Schedule (empty = now)<input name="when" type="datetime-local" /></label>
              <button className="primary" disabled={busy}>Save</button>
            </motion.form>
          )}
        </>
      )}

      {canWrite && (
        <>
          <h2>Generate videos</h2>
          <VideoStudio assets={assets} onDone={() => load().catch(() => {})} />
        </>
      )}

      <h2>Posts</h2>
      <div className="list">
        {!posts.length && <p className="muted">No posts yet.</p>}
        {posts.map((p) => (
          <div key={p.id} className="card">
            <div className="row">
              <div className="grow">
                <strong>{p.title || p.caption.slice(0, 80) || '(no caption)'}</strong>{' '}
                <span className="muted">{p.scheduledAt ? `· ${new Date(p.scheduledAt).toLocaleString()}` : ''}</span>
              </div>
              <span className={`badge ${p.status}`}>{p.status}</span>
              {canWrite && p.status === 'draft' && (
                <button disabled={busy} onClick={() => run(async () => ((await api<{ status: string }>(`/posts/${p.id}/publish`, { method: 'POST', body: {} })).status === 'pending' ? 'Waiting for approval' : 'Publishing'))}>
                  Publish now
                </button>
              )}
              {canWrite && p.status !== 'publishing' && (
                <button disabled={busy} onClick={() => confirm('Delete this post from Orbitry? (Already published posts stay online.)') && run(() => api(`/posts/${p.id}`, { method: 'DELETE' }))}>
                  Delete
                </button>
              )}
            </div>
            <ul style={{ margin: '8px 0 0' }}>
              {p.targets.map((t) => (
                <li key={t.id}>
                  {t.provider}: <span className={`badge ${t.status}`}>{t.status}</span> {t.url && <a href={t.url} target="_blank" rel="noreferrer">open</a>}{' '}
                  {t.metrics?.views != null && <span className="stat" style={{ marginLeft: 8 }}><strong>{t.metrics.views.toLocaleString()}</strong> views · <strong>{(t.metrics.likes ?? 0).toLocaleString()}</strong> likes</span>}{' '}
                  {t.error && <span className="error">{t.error}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

    </>
  );
}
