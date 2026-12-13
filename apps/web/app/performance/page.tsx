'use client';

import { ArrowUpRight, Clapperboard } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { InfoTip } from '@/components/InfoTip';
import { BrandLogo } from '@/components/Logo';
import { CountUp, Item, Stagger } from '@/components/motion';
import { EmptyGuide, PageHead, ShortVersion } from '@/components/PageGuide';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';

interface Stats { views: number; reach: number; likes: number; comments: number; shares: number; saves: number; watchTimeSeconds: number; engagementRate: number | null }
interface TopPost {
  id: string;
  title: string | null;
  caption: string;
  publishedAt: string | null;
  stats: Stats;
  platforms: { provider: string; url: string | null; metrics: Partial<Stats> | null; metricsAt: string | null }[];
}

const SORTS = [
  { id: 'views', label: 'Views' },
  { id: 'engagement', label: 'Engagement' },
  { id: 'likes', label: 'Likes' },
  { id: 'comments', label: 'Comments' },
  { id: 'shares', label: 'Shares' },
] as const;
const RANGES = [7, 30, 90] as const;
const PROVIDER: Record<string, string> = { youtube: 'YouTube', instagram: 'Instagram', 'tiktok-content': 'TikTok', sandbox: 'Sandbox', postiz: 'Postiz' };
const compact = (n: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const pct = (n: number | null) => (n == null ? '–' : `${(n * 100).toFixed(1)}%`);
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

const KPI_TIPS: Record<string, string> = {
  Views: 'How many times your posts were played or shown. Instagram counts reach when it has no view count.',
  'Engagement rate': 'Likes, comments, shares and saves, divided by views. Above 4% is strong for short video; under 1% means people scroll past.',
  Likes: 'Likes across every platform the posts went to.',
  Comments: 'Comments across platforms. Reply to them in the Inbox.',
  Shares: 'Shares and reposts. The best sign that a post travels on its own.',
};

/** Plain-words takeaways from the posts: totals, the best post, which platform and weekday work best. */
function takeaways(posts: TopPost[], totals: Stats, days: number): React.ReactNode[] {
  const lines: React.ReactNode[] = [];
  if (!posts.length) return lines;
  lines.push(
    <>
      Your {posts.length === 1 ? 'post' : `${posts.length} posts`} got <b className="n violet">{compact(totals.views)}</b> views in the last {days} days, and{' '}
      <b className="n cyan">{pct(totals.engagementRate)}</b> of viewers liked, commented, shared or saved.
    </>,
  );
  const best = [...posts].sort((a, b) => b.stats.views - a.stats.views)[0];
  if (best && posts.length > 1)
    lines.push(
      <>
        <b>“{(best.title || best.caption.split('\n')[0] || 'Untitled').slice(0, 60)}”</b> did best with {compact(best.stats.views)} views
        {totals.views ? <> ({Math.round((best.stats.views / totals.views) * 100)}% of all views)</> : null}.
      </>,
    );
  // Views by platform, from each post's per-platform counters.
  const byPlatform = new Map<string, number>();
  for (const p of posts) for (const x of p.platforms) byPlatform.set(x.provider, (byPlatform.get(x.provider) ?? 0) + Number(x.metrics?.views ?? x.metrics?.reach ?? 0));
  const ranked = [...byPlatform].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const sum = ranked.reduce((t, [, v]) => t + v, 0);
  if (ranked.length > 1 && sum)
    lines.push(
      <>
        <b>{PROVIDER[ranked[0][0]] ?? ranked[0][0]}</b> brought {Math.round((ranked[0][1] / sum) * 100)}% of the views,{' '}
        {ranked.slice(1).map(([p, v], i) => (
          <span key={p}>{i ? ', ' : ''}{PROVIDER[p] ?? p} {Math.round((v / sum) * 100)}%</span>
        ))}
        .
      </>,
    );
  // Best weekday, only with enough posts to mean something.
  const dated = posts.filter((p) => p.publishedAt);
  if (dated.length >= 6) {
    const avg = dated.reduce((t, p) => t + p.stats.views, 0) / dated.length;
    const byDay = new Map<number, number[]>();
    for (const p of dated) {
      const d = new Date(p.publishedAt!).getDay();
      byDay.set(d, [...(byDay.get(d) ?? []), p.stats.views]);
    }
    const days2 = [...byDay].filter(([, v]) => v.length >= 2).map(([d, v]) => [d, v.reduce((a, b) => a + b, 0) / v.length] as const);
    const top = days2.sort((a, b) => b[1] - a[1])[0];
    if (byDay.size >= 3 && top && avg && top[1] / avg >= 1.2)
      lines.push(
        <>
          Posts that went out on <b>{WEEKDAYS[top[0]]}</b> got <b className="n green">{(top[1] / avg).toFixed(1)}x</b> the views of your average post. Plan more for that day.
        </>,
      );
  }
  return lines;
}

export default function PerformancePage() {
  return <Shell>{() => <Performance />}</Shell>;
}

function Performance() {
  const toast = useToast();
  const [sort, setSort] = useState<(typeof SORTS)[number]['id']>('views');
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [res, setRes] = useState<{ data: TopPost[]; totals: Stats } | null>(null);

  useEffect(() => {
    api<{ data: TopPost[]; totals: Stats }>(`/insights/posts?days=${days}&sort=${sort}&limit=25`)
      .then(setRes)
      .catch((e) => toast('err', e.message));
  }, [sort, days]);

  const key = (p: TopPost) => (sort === 'engagement' ? (p.stats.engagementRate ?? 0) : p.stats[sort]);
  const max = Math.max(...(res?.data.map(key) ?? [0]), 1e-9);

  return (
    <>
      <PageHead
        title="Performance"
        lead="How your posts do after they go out: views, and how many viewers react."
        sources={['youtube', 'instagram', 'tiktok-content']}
        guide={{
          id: 'performance',
          steps: [
            { title: 'Publish from Content or Calendar', body: 'Posts you send through Orbitry are tracked on every platform they went to.' },
            { title: 'Counters refresh every hour', body: 'Views, likes, comments, shares and saves come from each platform and are added up per post.' },
            { title: 'Read the short version', body: 'It tells you which post, platform and weekday worked, so you know what to make next.' },
          ],
        }}
      >
        <div className="tabs">
          {RANGES.map((d) => (
            <button key={d} className={`tab ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>
              {days === d && <motion.span layoutId="perf-range" className="tab-pill" />}
              <span>{d}d</span>
            </button>
          ))}
        </div>
      </PageHead>

      {res && res.data.length > 0 && <ShortVersion lines={takeaways(res.data, res.totals, days)} />}

      {res && res.data.length > 0 && (
        <Stagger className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', marginTop: 16 }}>
          {(
            [
              ['Views', res.totals.views, compact, 'var(--accent)'],
              ['Engagement rate', res.totals.engagementRate ?? 0, (n: number) => pct(n), 'var(--accent-2)'],
              ['Likes', res.totals.likes, compact, 'var(--accent-3)'],
              ['Comments', res.totals.comments, compact, 'var(--good)'],
              ['Shares', res.totals.shares, compact, 'var(--warn)'],
            ] as const
          ).map(([label, value, fmt, color]) => (
            <Item key={label} className="card kpi">
              <div className="kpi-label">
                <span className="sw" style={{ background: color }} />
                {label}
                <InfoTip>{KPI_TIPS[label]}</InfoTip>
              </div>
              <div className="value">
                <CountUp value={value} format={fmt} />
              </div>
            </Item>
          ))}
        </Stagger>
      )}

      {res?.data.length !== 0 && (
      <div className="row" style={{ margin: '22px 0 10px' }}>
        <strong className="grow">Top posts</strong>
        <div className="tabs">
          {SORTS.map((s) => (
            <button key={s.id} className={`tab ${sort === s.id ? 'on' : ''}`} onClick={() => setSort(s.id)}>
              {sort === s.id && <motion.span layoutId="perf-sort" className="tab-pill" />}
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      </div>
      )}

      {!res ? (
        <div className="list">{[0, 1, 2, 3].map((i) => <div key={i} className="card shimmer" style={{ height: 70 }} />)}</div>
      ) : res.data.length === 0 ? (
        <EmptyGuide
          icon={Clapperboard}
          title={`No posts went out in the last ${days} days`}
          body="Once you publish a video from Orbitry, its views, likes, comments and shares on every platform show up here, with what worked best."
          sources={['youtube', 'instagram', 'tiktok-content']}
          action={{ href: '/content', label: 'Publish a video' }}
          secondary={<a className="button" href="/calendar">Open the calendar</a>}
        />
      ) : (
        <motion.div className="list" layout>
          {res.data.map((p, i) => (
            <motion.div key={p.id} layout className="card" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03, type: 'spring', stiffness: 380, damping: 32 }}>
              <div className="row" style={{ gap: 12 }}>
                <span className={`rank ${i < 3 ? 'top' : ''}`}>{i + 1}</span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.title || p.caption.split('\n')[0] || 'Untitled'}</div>
                  <div className="bar-track" style={{ marginTop: 8 }}>
                    <motion.div className="bar-fill" initial={{ scaleX: 0 }} animate={{ scaleX: key(p) / max }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1], delay: 0.1 + i * 0.03 }} />
                  </div>
                  <div className="row" style={{ gap: 14, marginTop: 8, flexWrap: 'wrap' }}>
                    <span className="stat"><strong>{compact(p.stats.views)}</strong> views</span>
                    <span className="stat"><strong>{pct(p.stats.engagementRate)}</strong> engagement</span>
                    <span className="stat"><strong>{compact(p.stats.likes)}</strong> likes</span>
                    <span className="stat"><strong>{compact(p.stats.comments)}</strong> comments</span>
                    <span className="stat"><strong>{compact(p.stats.shares)}</strong> shares</span>
                    <span className="grow" />
                    <span className="post-platforms">
                      {p.platforms.map((x) =>
                        x.url ? (
                          <a key={x.provider} href={x.url} target="_blank" rel="noreferrer" title={`Open on ${PROVIDER[x.provider] ?? x.provider}`}>
                            <BrandLogo id={x.provider} size={18} /> {PROVIDER[x.provider] ?? x.provider} <ArrowUpRight size={11} />
                          </a>
                        ) : (
                          <span key={x.provider} className="pp"><BrandLogo id={x.provider} size={18} /> {PROVIDER[x.provider] ?? x.provider}</span>
                        ),
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          ))}
        </motion.div>
      )}
    </>
  );
}
