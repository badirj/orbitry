'use client';

import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CountUp, Item, Stagger } from '@/components/motion';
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
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="grow">
          <h1>Performance</h1>
          <p className="muted">How your posts do on YouTube, Instagram and TikTok. Counters refresh every hour.</p>
        </div>
        <div className="tabs">
          {RANGES.map((d) => (
            <button key={d} className={`tab ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>
              {days === d && <motion.span layoutId="perf-range" className="tab-pill" />}
              <span>{d}d</span>
            </button>
          ))}
        </div>
      </div>

      {res && (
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
              <div className="muted" style={{ fontSize: 12 }}>
                <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 3, background: color, marginRight: 6 }} />
                {label}
              </div>
              <div className="value">
                <CountUp value={value} format={fmt} />
              </div>
            </Item>
          ))}
        </Stagger>
      )}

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

      {!res ? (
        <div className="list">{[0, 1, 2, 3].map((i) => <div key={i} className="card shimmer" style={{ height: 70 }} />)}</div>
      ) : res.data.length === 0 ? (
        <div className="card muted" style={{ textAlign: 'center', padding: 36 }}>
          No published posts in the last {days} days. <Link href="/calendar">Plan one in the calendar <ArrowRight size={12} className="ico" /></Link>
        </div>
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
                    {p.platforms.map((x) =>
                      x.url ? (
                        <a key={x.provider} className="badge" href={x.url} target="_blank" rel="noreferrer">
                          {PROVIDER[x.provider] ?? x.provider} <ArrowUpRight size={11} className="ico" />
                        </a>
                      ) : (
                        <span key={x.provider} className="badge">{PROVIDER[x.provider] ?? x.provider}</span>
                      ),
                    )}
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
