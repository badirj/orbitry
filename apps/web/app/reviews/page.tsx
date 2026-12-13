'use client';

import { MessageSquareReply, Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/Logo';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';

interface Review {
  id: string;
  provider: string;
  rating: number;
  title: string | null;
  body: string;
  author: string | null;
  territory: string | null;
  appVersion: string | null;
  reviewedAt: string;
  replyBody: string | null;
}
interface Result {
  data: Review[];
  summary: { total: number; averageRating: number | null; byRating: Record<string, number> };
}

const LIMIT: Record<string, number> = { 'google-play': 350, 'app-store-connect': 5970 };

export default function ReviewsPage() {
  return <Shell>{(me) => <Reviews canWrite={me.canWrite} />}</Shell>;
}

function Reviews({ canWrite }: { canWrite: boolean }) {
  const [filter, setFilter] = useState({ maxRating: '', unanswered: true, days: '30' });
  const [res, setRes] = useState<Result | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => {
    const q = new URLSearchParams({ days: filter.days, limit: '100' });
    if (filter.maxRating) q.set('maxRating', filter.maxRating);
    if (filter.unanswered) q.set('unanswered', 'true');
    return api<Result>(`/reviews?${q}`).then(setRes);
  };
  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, [filter]);

  async function reply(r: Review) {
    try {
      const out = await api<{ status: string; error: string | null }>('/actions', {
        method: 'POST',
        body: { kind: 'review.reply', params: { reviewId: r.id, text: draft[r.id] } },
      });
      setMsg(out.status === 'executed' ? 'Reply posted' : out.status === 'pending' ? 'Reply waiting for approval' : `${out.status}: ${out.error ?? ''}`);
      setDraft({ ...draft, [r.id]: '' });
      await load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <>
      <h1>Reviews</h1>
      <p className="muted">App Store and Google Play reviews in one place. Replies post to the store.</p>
      {res && (
        <div className="card review-summary">
          <div>
            <div className="big-rating">{res.summary.averageRating ?? '–'}</div>
            <Stars n={Math.round(res.summary.averageRating ?? 0)} />
            <div className="muted" style={{ fontSize: 12 }}>{res.summary.total} reviews · {filter.days} days</div>
          </div>
          <div className="dist">
            {[5, 4, 3, 2, 1].map((k) => {
              const n = res.summary.byRating[k] ?? 0;
              return (
                <div key={k} className="dist-row">
                  <span>{k}</span>
                  <span className="dist-bar"><span style={{ width: `${res.summary.total ? (n / res.summary.total) * 100 : 0}%` }} /></span>
                  <span className="muted">{n}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div className="row" style={{ gap: 8, margin: '12px 0' }}>
        <select value={filter.maxRating} onChange={(e) => setFilter({ ...filter, maxRating: e.target.value })}>
          <option value="">All ratings</option>
          <option value="2">1–2 stars</option>
          <option value="3">1–3 stars</option>
        </select>
        <select value={filter.days} onChange={(e) => setFilter({ ...filter, days: e.target.value })}>
          <option value="7">7 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
        </select>
        <label className="row" style={{ gap: 8, flexDirection: 'row', color: 'var(--text)' }}>
          <input className="switch" type="checkbox" checked={filter.unanswered} onChange={(e) => setFilter({ ...filter, unanswered: e.target.checked })} /> Unanswered only
        </label>
      </div>
      {msg && <p className="muted">{msg}</p>}
      {res && !res.data.length && (
        <div className="empty">
          <span className="empty-icon"><Star size={20} /></span>
          <b>No reviews match</b>
          <p>Reviews come in with App Store Connect and Google Play syncs.</p>
        </div>
      )}
      <div className="list">
        {res?.data.map((r) => (
          <div key={r.id} className="card">
            <div className="row">
              <BrandLogo id={r.provider} size={28} />
              <div className="grow" style={{ minWidth: 0 }}>
                <Stars n={r.rating} /> {r.title && <strong style={{ marginLeft: 6 }}>{r.title}</strong>}
              </div>
              <span className="muted">
                {r.provider === 'google-play' ? 'Google Play' : 'App Store'} · {r.territory ?? ''} {r.appVersion ? `v${r.appVersion}` : ''} · {new Date(r.reviewedAt).toLocaleDateString('en-US')}
              </span>
            </div>
            <p>{r.body}</p>
            {r.replyBody && (
              <p className="reply"><MessageSquareReply size={14} /> {r.replyBody}</p>
            )}
            {canWrite && (
              <div className="stack">
                <textarea
                  rows={2}
                  maxLength={LIMIT[r.provider]}
                  placeholder={r.replyBody ? 'Replace reply…' : 'Write a public reply…'}
                  value={draft[r.id] ?? ''}
                  onChange={(e) => setDraft({ ...draft, [r.id]: e.target.value })}
                />
                <div className="row">
                  <span className="muted grow">{(draft[r.id] ?? '').length}/{LIMIT[r.provider]}</span>
                  <button className="primary" disabled={!draft[r.id]?.trim()} onClick={() => reply(r)}>Reply</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="stars" aria-label={`${n} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={13} fill={i <= n ? 'currentColor' : 'none'} strokeWidth={i <= n ? 0 : 1.6} />
      ))}
    </span>
  );
}
