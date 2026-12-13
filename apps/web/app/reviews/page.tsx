'use client';

import { MessageSquareReply, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { BrandLogo } from '@/components/Logo';
import { EmptyGuide, PageHead, ShortVersion } from '@/components/PageGuide';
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
  summary: {
    total: number;
    averageRating: number | null;
    byRating: Record<string, number>;
    unanswered?: number;
    previous?: { total: number; averageRating: number | null };
  };
}

/**
 * What a review is about, found by plain keywords (no AI). Lets you see at a glance whether people
 * complain about crashes or price, and filter to one topic to reply to them together.
 */
const TOPICS = [
  { id: 'bugs', label: 'Bugs and crashes', replyLabel: 'Sorry, please update', color: '#f87171', re: /crash|bug|freez|froze|broken|glitch|stuck|\blag|not working|doesn.?t work|won.?t (open|load)|error/i,
    reply: 'Sorry about this. We fixed several issues in the latest update, so please update the app. If it still happens, write to us from Settings and we will look at it right away.' },
  { id: 'price', label: 'Price and subscription', replyLabel: 'Explain the pricing', color: '#fbbf24', re: /price|expensive|subscription|paywall|\bpay|refund|charg|trial|cost|money|premium/i,
    reply: 'Thanks for the honest feedback on pricing. The free version keeps the core features, and you can cancel a subscription any time in your store settings. Write to us if you were charged by mistake.' },
  { id: 'ads', label: 'Ads', replyLabel: 'About the ads', color: '#fb923c', re: /\bads?\b|advert/i,
    reply: 'Thanks for telling us. We are reducing how often ads show, and Premium removes them completely.' },
  { id: 'account', label: 'Login and data', replyLabel: 'Offer to restore', color: '#60a5fa', re: /log ?in|sign ?in|account|password|sync|lost (my |all )?(data|progress)/i,
    reply: 'Sorry for the trouble with your account. Please write to us from Settings with the email you signed up with and we will restore it.' },
  { id: 'request', label: 'Feature requests', replyLabel: 'Idea noted', color: '#22d3ee', re: /please add|wish|would be (nice|great)|feature|should have|missing|add (a|an|the|more)/i,
    reply: 'Thanks for the idea. We have added it to our list and will let you know in the release notes when it ships.' },
  { id: 'praise', label: 'Praise', replyLabel: 'Thank you', color: '#34d399', re: /love|great|amazing|best|awesome|helpful|perfect|excellent/i, minRating: 4,
    reply: 'Thank you so much! Reviews like yours keep us going.' },
] as const;
type TopicId = (typeof TOPICS)[number]['id'];

function topicsOf(r: Review): TopicId[] {
  const text = `${r.title ?? ''} ${r.body}`;
  return TOPICS.filter((t) => t.re.test(text) && (!('minRating' in t) || r.rating >= t.minRating)).map((t) => t.id);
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
  const [topic, setTopic] = useState<TopicId | null>(null);
  const tagged = useMemo(() => (res?.data ?? []).map((r) => ({ r, topics: topicsOf(r) })), [res]);
  const counts = useMemo(() => Object.fromEntries(TOPICS.map((t) => [t.id, tagged.filter((x) => x.topics.includes(t.id)).length])), [tagged]);
  const shown = topic ? tagged.filter((x) => x.topics.includes(topic)) : tagged;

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
      <PageHead
        title="Reviews"
        lead="What people write about your apps in the App Store and Google Play, sorted by topic. Replies post straight to the store."
        sources={['app-store-connect', 'google-play']}
        guide={{
          id: 'reviews',
          steps: [
            { title: 'Reviews arrive with each sync', body: 'From App Store Connect and Google Play, for every app you connected.' },
            { title: 'Topics are spotted for you', body: 'Crashes, price, ads, login and feature requests are tagged from the words people use, so you can reply to one kind at a time.' },
            { title: 'Reply in one click', body: 'Start from a suggested reply, make it yours and post it. People often raise their rating after a reply.' },
          ],
        }}
      />
      {res && res.summary.total > 0 && <ShortVersion lines={summaryLines(res, filter.days, counts)} />}
      {res && res.summary.total > 0 && (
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
      {tagged.length > 0 && (
        <div className="chips" style={{ marginBottom: 12 }}>
          <button className={`chip ${!topic ? 'on' : ''}`} onClick={() => setTopic(null)}>
            All topics <span className="count">{tagged.length}</span>
          </button>
          {TOPICS.filter((t) => counts[t.id]).map((t) => (
            <button key={t.id} className={`chip ${topic === t.id ? 'on' : ''}`} onClick={() => setTopic(topic === t.id ? null : t.id)}>
              <span className="dot" style={{ background: t.color }} /> {t.label} <span className="count">{counts[t.id]}</span>
            </button>
          ))}
        </div>
      )}
      {msg && <p className="muted">{msg}</p>}
      {res && res.summary.total === 0 && (
        <EmptyGuide
          icon={Star}
          title={`No reviews in the last ${filter.days} days`}
          body="Reviews arrive with App Store Connect and Google Play syncs. Connect your store accounts on the app page and the newest reviews show up here, tagged by topic."
          sources={['app-store-connect', 'google-play']}
          action={{ href: '/apps', label: 'Connect a store' }}
          secondary={filter.days !== '90' ? <button onClick={() => setFilter({ ...filter, days: '90' })}>Look at 90 days</button> : undefined}
        />
      )}
      {res && res.summary.total > 0 && !shown.length && (
        <div className="empty">
          <span className="empty-icon"><Star size={20} /></span>
          <b>{filter.unanswered ? 'Every review here has a reply' : 'No reviews match'}</b>
          <p>{filter.unanswered ? 'Nice work. Turn off “Unanswered only” to see them all.' : 'Try another rating or topic.'}</p>
        </div>
      )}
      <div className="list">
        {shown.map(({ r, topics }) => (
          <div key={r.id} className="card">
            <div className="row">
              <BrandLogo id={r.provider} size={28} />
              <div className="grow" style={{ minWidth: 0 }}>
                <Stars n={r.rating} /> {r.title && <strong style={{ marginLeft: 6 }}>{r.title}</strong>}
                {topics.length > 0 && (
                  <span className="topic-tags">
                    {topics.map((id) => {
                      const t = TOPICS.find((x) => x.id === id)!;
                      return <span key={id} className="topic-tag" style={{ color: t.color }}>{t.label}</span>;
                    })}
                  </span>
                )}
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
                {!draft[r.id] && (
                  <div className="quick-replies">
                    <span className="muted">Start from:</span>
                    {(topics.length ? topics : r.rating >= 4 ? (['praise'] as TopicId[]) : []).map((id) => {
                      const t = TOPICS.find((x) => x.id === id)!;
                      return (
                        <button key={id} className="chip" onClick={() => setDraft({ ...draft, [r.id]: t.reply })}>
                          {t.replyLabel}
                        </button>
                      );
                    })}
                    {!topics.includes('praise') && r.rating < 4 && (
                      <button className="chip" onClick={() => setDraft({ ...draft, [r.id]: 'Thanks for taking the time to write this. ' })}>Blank thank-you</button>
                    )}
                  </div>
                )}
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

function summaryLines(res: Result, days: string, counts: Record<string, number>): React.ReactNode[] {
  const { total, averageRating: avg, byRating, unanswered, previous } = res.summary;
  const lines: React.ReactNode[] = [];
  // Right after connecting, the earlier period may be only partly imported: compare only with enough reviews.
  const prev = previous && previous.total >= 5 ? previous.averageRating : null;
  const diff = avg != null && prev != null ? avg - prev : 0;
  lines.push(
    <>
      <b className="n amber">{avg?.toFixed(1) ?? '–'} stars</b> on average from {total} {total === 1 ? 'review' : 'reviews'} in the last {days} days
      {prev != null && Math.abs(diff) >= 0.05 ? (
        <>
          , <span className={`trend ${diff > 0 ? 'up' : 'down'}`}>{diff > 0 ? 'up' : 'down'} from {prev.toFixed(1)}</span>
        </>
      ) : prev != null ? (
        <>, about the same as before</>
      ) : null}
      .
    </>,
  );
  const low = (byRating[1] ?? 0) + (byRating[2] ?? 0);
  if (low)
    lines.push(
      <>
        <b className="n red">{Math.round((low / total) * 100)}%</b> are 1 or 2 stars. These pull the store rating down the most, so answer them first.
      </>,
    );
  const top = TOPICS.filter((t) => t.id !== 'praise' && counts[t.id] >= 2).sort((a, b) => counts[b.id] - counts[a.id])[0];
  if (top)
    lines.push(
      <>
        In the reviews below, <b style={{ color: top.color }}>{top.label.toLowerCase()}</b> come up most ({counts[top.id]}).
      </>,
    );
  if (unanswered)
    lines.push(
      <>
        <b className="n violet">{unanswered}</b> {unanswered === 1 ? 'review has' : 'reviews have'} no reply yet.
      </>,
    );
  return lines;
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
