'use client';

import { CheckCheck, Heart, RefreshCw, Sparkles , Inbox as InboxIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Typewriter, useAi } from '@/components/AiComposer';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { PageHead } from '@/components/PageGuide';

interface Comment {
  id: string;
  postId: string;
  provider: string;
  author: string | null;
  body: string;
  likeCount: number | null;
  commentedAt: string;
  replyBody: string | null;
  repliedAt: string | null;
  doneAt: string | null;
  post: { id: string; title: string | null; caption: string };
  postUrl: string | null;
}

const TABS = [
  { id: 'open', label: 'Open' },
  { id: 'replied', label: 'Replied' },
  { id: 'done', label: 'Done' },
  { id: 'all', label: 'All' },
] as const;

const PROVIDER: Record<string, string> = { youtube: 'YouTube', instagram: 'Instagram', 'tiktok-content': 'TikTok', sandbox: 'Sandbox' };

/** Stable, pleasant colour per author. */
const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 60 ? `${Math.max(1, m)}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

export default function InboxPage() {
  return <Shell>{(me) => <Inbox canWrite={me.canWrite} />}</Shell>;
}

function Inbox({ canWrite }: { canWrite: boolean }) {
  const toast = useToast();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('open');
  const [data, setData] = useState<Comment[] | null>(null);
  const [open, setOpen] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('orbitry:counts', { detail: { inbox: open } }));
  }, [open]);

  const load = async () => {
    const r = await api<{ data: Comment[]; open: number }>(`/comments?status=${tab}&limit=100`);
    setData(r.data);
    setOpen(r.open);
  };
  useEffect(() => {
    load().catch((e) => toast('err', e.message));
  }, [tab]);

  async function refreshAll() {
    setRefreshing(true);
    try {
      // Refresh the posts the inbox knows about, plus recent ones via the top list.
      const top = await api<{ data: { id: string }[] }>('/insights/posts?days=30&limit=20');
      const ids = [...new Set([...top.data.map((p) => p.id), ...(data ?? []).map((c) => c.postId)])].slice(0, 20);
      await Promise.all(ids.map((id) => api(`/posts/${id}/refresh`, { method: 'POST' }).catch(() => null)));
      await load();
      toast('ok', 'Inbox is up to date');
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  const remove = (id: string) => setData((d) => d && d.filter((c) => c.id !== id));

  return (
    <>
      <PageHead
        title="Inbox"
        lead="Comments on your posts from every platform, in one list. Reply here; replies drafted by agents wait for your approval."
        sources={['youtube', 'instagram', 'tiktok-content']}
        guide={{ id: 'inbox', steps: [{ title: 'Comments arrive every hour', body: 'From the posts you published through Orbitry.' }, { title: 'Work through the open list', body: 'Reply or mark a comment done, and it moves out of the way.' }, { title: 'Agents can draft replies', body: 'A connected AI agent can suggest replies. They wait in Approvals until you say yes.' }] }}
      >
        <button onClick={refreshAll} disabled={refreshing}>
          <motion.span style={{ display: 'inline-block' }} animate={refreshing ? { rotate: 360 } : { rotate: 0 }} transition={refreshing ? { repeat: Infinity, duration: 0.9, ease: 'linear' } : {}}>
            <RefreshCw size={14} />
          </motion.span>{' '}
          Refresh
        </button>
      </PageHead>

      <div className="tabs" style={{ margin: '14px 0' }}>
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
            {tab === t.id && <motion.span layoutId="inbox-tab" className="tab-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
            <span>
              {t.label}
              {t.id === 'open' && open > 0 ? ` · ${open}` : ''}
            </span>
          </button>
        ))}
      </div>

      {data === null ? (
        <div className="list">{[0, 1, 2].map((i) => <div key={i} className="card shimmer" style={{ height: 96 }} />)}</div>
      ) : data.length === 0 ? (
        <motion.div className="card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} style={{ textAlign: 'center', padding: 40 }}>
          <span className="empty-icon" style={{ margin: '0 auto 10px' }}>{tab === 'open' ? <CheckCheck size={20} /> : <InboxIcon size={20} />}</span>
          <strong>{tab === 'open' ? 'Inbox zero' : 'Nothing here'}</strong>
          <p className="muted" style={{ marginTop: 4 }}>
            {tab === 'open' ? 'New comments on YouTube and Instagram posts show up here within 15 minutes.' : 'Comments you handle land in this tab.'}
          </p>
        </motion.div>
      ) : (
        <motion.div className="list" layout>
          <AnimatePresence initial={false}>
            {data.map((c, i) => (
              <CommentCard key={c.id} c={c} i={i} canWrite={canWrite} onHandled={(m) => (toast('ok', m), tab === 'open' ? remove(c.id) : load(), setOpen((n) => (tab === 'open' ? n - 1 : n)))} />
            ))}
          </AnimatePresence>
        </motion.div>
      )}
    </>
  );
}

function CommentCard({ c, i, canWrite, onHandled }: { c: Comment; i: number; canWrite: boolean; onHandled: (msg: string) => void }) {
  const ai = useAi();
  const toast = useToast();
  const [reply, setReply] = useState('');
  const [drafted, setDrafted] = useState<string | null>(null);
  const [intent, setIntent] = useState<string | null>(null);
  const [busy, setBusy] = useState<'draft' | 'send' | 'done' | null>(null);
  const handled = !!c.replyBody || !!c.doneAt;

  async function draft() {
    setBusy('draft');
    try {
      const r = await api<{ text: string; intent: string }>('/ai/reply', { method: 'POST', body: { commentId: c.id } });
      setDrafted(r.text);
      setIntent(r.intent);
      setReply(r.text);
    } catch (e) {
      toast('err', (e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function send() {
    setBusy('send');
    try {
      const r = await api<{ status: string }>(`/comments/${c.id}/reply`, { method: 'POST', body: { text: reply } });
      onHandled(r.status === 'pending' ? 'Reply waits for approval' : r.status === 'failed' ? 'Reply failed, see Approvals' : 'Reply posted');
    } catch (e) {
      toast('err', (e as Error).message);
      setBusy(null);
    }
  }
  async function done(v: boolean) {
    setBusy('done');
    try {
      await api(`/comments/${c.id}/done`, { method: 'POST', body: { done: v } });
      onHandled(v ? 'Marked as done' : 'Moved back to open');
    } catch (e) {
      toast('err', (e as Error).message);
      setBusy(null);
    }
  }

  const name = c.author ?? 'someone';
  return (
    <motion.div
      layout
      className="card"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * 0.04 } }}
      exit={{ opacity: 0, x: 60, height: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, transition: { duration: 0.28 } }}
      style={{ overflow: 'hidden' }}
    >
      <div className="comment">
        <div className="avatar" style={{ background: `linear-gradient(135deg, hsl(${hue(name)} 70% 55%), hsl(${(hue(name) + 50) % 360} 70% 45%))` }}>{name.slice(0, 1).toUpperCase()}</div>
        <div className="bubble">
          <div className="row" style={{ gap: 8 }}>
            <strong>@{name}</strong>
            <span className="badge">{PROVIDER[c.provider] ?? c.provider}</span>
            {intent && <span className={`badge ${intent === 'complaint' || intent === 'support' ? 'failed' : intent === 'spam' ? '' : 'published'}`}>{intent}</span>}
            <span className="muted grow" style={{ fontSize: 12 }}>{ago(c.commentedAt)} ago{c.likeCount ? <> · <Heart size={11} className="ico" /> {c.likeCount}</> : ''}</span>
          </div>
          <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{c.body}</div>
          <div className="quote">
            on {c.postUrl ? <a href={c.postUrl} target="_blank" rel="noreferrer">“{(c.post.title || c.post.caption).slice(0, 70)}”</a> : `“${(c.post.title || c.post.caption).slice(0, 70)}”`}
          </div>

          {c.replyBody && (
            <div className="row" style={{ marginTop: 10, gap: 8, alignItems: 'flex-start' }}>
              <span className="badge published">You</span>
              <span style={{ fontSize: 13 }}>{c.replyBody}</span>
            </div>
          )}

          {canWrite && !handled && (
            <div className="reply-box" style={{ marginTop: 10 }}>
              {drafted && reply === drafted ? (
                <div className="ai-text card" style={{ padding: 10, cursor: 'text' }} onClick={() => setDrafted(null)} title="Click to edit">
                  <Typewriter text={drafted} />
                </div>
              ) : (
                <textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder={`Reply to @${name}…`} rows={2} />
              )}
              <div className="row" style={{ marginTop: 8, gap: 8 }}>
                {ai?.enabled && (
                  <motion.button whileTap={{ scale: 0.95 }} onClick={draft} disabled={!!busy}>
                    <span className="ai-spark" style={{ width: 18, height: 18, marginRight: 6 }}><Sparkles size={11} /></span>
                    {busy === 'draft' ? 'Drafting…' : drafted ? 'Redraft' : 'Draft reply'}
                  </motion.button>
                )}
                <span className="grow" />
                <button onClick={() => done(true)} disabled={!!busy}>Mark done</button>
                <motion.button className="primary" whileTap={{ scale: 0.95 }} onClick={send} disabled={!!busy || !reply.trim()}>
                  {busy === 'send' ? 'Sending…' : 'Send reply'}
                </motion.button>
              </div>
            </div>
          )}
          {canWrite && c.doneAt && !c.replyBody && (
            <button style={{ marginTop: 10 }} onClick={() => done(false)} disabled={!!busy}>
              Reopen
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
