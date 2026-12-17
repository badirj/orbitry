'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { CalendarClock, Film, ImageIcon, PenLine, Send, Trash2, Upload } from 'lucide-react';
import { AiComposer } from '@/components/AiComposer';
import { BrandLogo } from '@/components/Logo';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { VideoStudio } from '@/components/VideoStudio';
import { PageHead } from '@/components/PageGuide';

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
  const [assetId, setAssetId] = useState('');
  const [publish, setPublish] = useState(true);
  const [when, setWhen] = useState('');
  const asset = assets.find((a) => a.id === assetId);
  // The button says what it will do: an empty schedule with publishing on means right now.
  const submitLabel = !publish ? 'Save draft' : when ? 'Schedule' : 'Publish now';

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
    await run(async () => {
      const post = await api<Post>('/posts', {
        method: 'POST',
        body: { assetId: fd.get('assetId') || undefined, title: title || undefined, caption, targets },
      });
      setCaption('');
      setTitle('');
      if (!publish) return 'Draft saved';
      const r = await api<{ status: string }>(`/posts/${post.id}/publish`, {
        method: 'POST',
        body: { scheduledAt: when ? new Date(when).toISOString() : undefined },
      });
      form.reset();
      setWhen('');
      return r.status === 'pending' ? 'Waiting for approval' : when ? 'Scheduled' : 'Publishing';
    });
  }

  return (
    <>
      <PageHead
        title="Content"
        lead="Upload a video once and publish it to YouTube, Instagram, TikTok and anything Postiz reaches."
        sources={['youtube', 'instagram', 'tiktok-content', 'postiz']}
        guide={{ id: 'content', steps: [{ title: 'Connect your channels', body: 'YouTube, Instagram and TikTok directly, or 30+ more through Postiz.' }, { title: 'Upload and write once', body: 'One video and one caption. Orbitry fits it to each platform.' }, { title: 'Publish now or schedule', body: 'Scheduled posts go on the Calendar; their numbers show in Performance.' }] }}
      />

      {canWrite && (
        <>
          <h2>New post</h2>
          {!channels.length ? (
            <div className="empty">
              <span className="empty-icon"><Send size={20} /></span>
              <b>No publishing channels yet</b>
              <p>Connect YouTube, Instagram, TikTok or Postiz once (from any app’s page, or Connectors), then posts go out from here.</p>
              <div className="row" style={{ gap: 6, marginTop: 6 }}>
                {['youtube', 'instagram', 'tiktok-content', 'postiz'].map((id) => <BrandLogo key={id} id={id} size={28} />)}
              </div>
            </div>
          ) : (
            <div className="composer">
            <motion.form className="stack card" onSubmit={create} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <span className="field-label">Channels</span>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: -6 }}>
                {channels.map((c) => {
                  const on = picked.includes(c.id);
                  return (
                    <motion.button
                      type="button"
                      key={c.id}
                      className={`toggle-chip ${on ? 'on' : ''}`}
                      style={{ padding: '4px 11px 4px 4px' }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setPicked((x) => (on ? x.filter((y) => y !== c.id) : [...x, c.id]))}
                    >
                      <BrandLogo id={c.provider} size={22} />
                      {c.name}
                    </motion.button>
                  );
                })}
              </div>
              <label>
                Media
                <select name="assetId" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
                  <option value="">None (text post, Postiz only)</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.kind} · {(a.size / 1048576).toFixed(1)} MB
                    </option>
                  ))}
                </select>
              </label>
              <label className="button" style={{ alignSelf: 'flex-start', flexDirection: 'row', color: 'var(--text)', cursor: 'pointer' }}>
                <Upload size={14} /> Upload video or image
                <input type="file" hidden accept="video/mp4,video/quicktime,image/jpeg,image/png,image/webp" onChange={uploadFile} disabled={busy} />
              </label>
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
              <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label className="grow">
                  <span className="row" style={{ gap: 6 }}><CalendarClock size={13} /> Schedule (empty = now)</span>
                  <input name="when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} disabled={!publish} />
                </label>
                <label className="row" style={{ gap: 6, flexDirection: 'row', paddingBottom: 9 }}>
                  <input type="checkbox" name="publish" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Publish after saving
                </label>
                <button className="primary" disabled={busy}>
                  {publish ? <Send size={14} /> : <PenLine size={14} />} {submitLabel}
                </button>
              </div>
            </motion.form>
            <div className="phone" aria-label="Preview">
              <div className="phone-screen">
                <span className="phone-notch" />
                <div className="phone-media blank">
                  {asset ? (asset.kind === 'video' ? <Film size={34} /> : <ImageIcon size={34} />) : <PenLine size={30} />}
                </div>
                <div className="phone-caption">
                  {title && <b>{title}</b>}
                  {caption || <span style={{ opacity: 0.5 }}>Your caption shows here as it will look in the feed.</span>}
                </div>
              </div>
              <div className="row" style={{ justifyContent: 'center', gap: 5, marginTop: 10 }}>
                {[...new Set(channels.filter((c) => picked.includes(c.id)).map((c) => c.provider))].map((p) => <BrandLogo key={p} id={p} size={20} />)}
              </div>
            </div>
            </div>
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
        {!posts.length && (
          <div className="empty">
            <span className="empty-icon"><PenLine size={20} /></span>
            <b>No posts yet</b>
            <p>Drafts, scheduled and published posts land here with their views and likes.</p>
          </div>
        )}
        {posts.map((p) => (
          <div key={p.id} className="card">
            <div className="row">
              <div className="grow">
                <strong>{p.title || p.caption.slice(0, 80) || '(no caption)'}</strong>{' '}
                <span className="muted">{p.scheduledAt ? `· ${new Date(p.scheduledAt).toLocaleString('en-US')}` : ''}</span>
              </div>
              <span className={`badge ${p.status}`}>{p.status}</span>
              {canWrite && p.status === 'draft' && (
                <button disabled={busy} onClick={() => run(async () => ((await api<{ status: string }>(`/posts/${p.id}/publish`, { method: 'POST', body: {} })).status === 'pending' ? 'Waiting for approval' : 'Publishing'))}>
                  Publish now
                </button>
              )}
              {canWrite && p.status !== 'publishing' && (
                <button className="icon-btn" aria-label="Delete post" title="Delete" disabled={busy} onClick={() => confirm('Delete this post from Orbitry? (Already published posts stay online.)') && run(() => api(`/posts/${p.id}`, { method: 'DELETE' }))}>
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            <ul className="row" style={{ margin: '10px 0 0', padding: 0, listStyle: 'none', flexWrap: 'wrap', gap: 8 }}>
              {p.targets.map((t) => (
                <li key={t.id} className="target">
                  <BrandLogo id={t.provider} size={20} /> <span className={`badge ${t.status}`}>{t.status}</span> {t.url && <a href={t.url} target="_blank" rel="noreferrer">open</a>}{' '}
                  {t.metrics?.views != null && <span className="stat" style={{ marginLeft: 8 }}><strong>{t.metrics.views.toLocaleString('en-US')}</strong> views · <strong>{(t.metrics.likes ?? 0).toLocaleString('en-US')}</strong> likes</span>}{' '}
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
