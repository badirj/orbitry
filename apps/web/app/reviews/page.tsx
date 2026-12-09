'use client';

import { useEffect, useState } from 'react';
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
      {res && (
        <p className="muted">
          {res.summary.total} reviews in {filter.days} days · average {res.summary.averageRating ?? '–'}★ ·{' '}
          {[5, 4, 3, 2, 1].map((k) => `${k}★ ${res.summary.byRating[k] ?? 0}`).join(' · ')}
        </p>
      )}
      <div className="row" style={{ gap: 8, margin: '12px 0' }}>
        <select value={filter.maxRating} onChange={(e) => setFilter({ ...filter, maxRating: e.target.value })}>
          <option value="">All ratings</option>
          <option value="2">1–2★</option>
          <option value="3">1–3★</option>
        </select>
        <select value={filter.days} onChange={(e) => setFilter({ ...filter, days: e.target.value })}>
          <option value="7">7 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
        </select>
        <label className="row" style={{ gap: 6 }}>
          <input type="checkbox" checked={filter.unanswered} onChange={(e) => setFilter({ ...filter, unanswered: e.target.checked })} /> Unanswered only
        </label>
      </div>
      {msg && <p className="muted">{msg}</p>}
      {res && !res.data.length && <p className="muted">No reviews match. Reviews come in with App Store Connect and Google Play syncs.</p>}
      <div className="list">
        {res?.data.map((r) => (
          <div key={r.id} className="card">
            <div className="row">
              <div className="grow">
                <strong>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</strong> {r.title && <strong>{r.title}</strong>}
              </div>
              <span className="muted">
                {r.provider === 'google-play' ? 'Google Play' : 'App Store'} · {r.territory ?? ''} {r.appVersion ? `v${r.appVersion}` : ''} · {new Date(r.reviewedAt).toLocaleDateString()}
              </span>
            </div>
            <p>{r.body}</p>
            {r.replyBody && <p className="muted">↳ {r.replyBody}</p>}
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
