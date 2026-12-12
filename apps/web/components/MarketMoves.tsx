'use client';

import { motion } from 'motion/react';
import {
  ArrowRight,
  Image as ImageIcon,
  Lock,
  Megaphone,
  MessageSquareHeart,
  Package,
  Star,
  Tag,
  TrendingDown,
  TrendingUp,
  Trophy,
  Type,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, fmt } from '@/lib/api';
import { AppIcon } from './Logo';

type Kind = 'ads' | 'version' | 'rating' | 'price' | 'name' | 'screenshots' | 'reviews' | 'climb' | 'drop' | 'top10';
interface Move {
  id: string;
  kind: Kind;
  at: string;
  appName: string;
  iconUrl: string | null;
  mine: boolean;
  title: string;
  detail: string | null;
  href: string | null;
  locked?: boolean;
}
interface Moves {
  data: Move[];
  lockedCount: number;
  tracking: { competitors: number; keywords: number };
}

const KIND: Record<Kind, { icon: LucideIcon; color: string; label: string }> = {
  ads: { icon: Megaphone, color: '#f472b6', label: 'New ads' },
  version: { icon: Package, color: '#60a5fa', label: 'Update' },
  rating: { icon: Star, color: '#fbbf24', label: 'Rating' },
  price: { icon: Tag, color: '#34d399', label: 'Price' },
  name: { icon: Type, color: '#a78bfa', label: 'Renamed' },
  screenshots: { icon: ImageIcon, color: '#22d3ee', label: 'Screenshots' },
  reviews: { icon: MessageSquareHeart, color: '#fb923c', label: 'Rating spike' },
  climb: { icon: TrendingUp, color: '#34d399', label: 'Climb' },
  drop: { icon: TrendingDown, color: '#f87171', label: 'Drop' },
  top10: { icon: Trophy, color: '#facc15', label: 'Top 10' },
};

/** "What moved in your market": competitors' ads and listings, rating spikes and keyword moves. */
export function MarketMoves() {
  const [moves, setMoves] = useState<Moves | null>(null);
  useEffect(() => {
    api<Moves>('/moves?limit=10').then(setMoves).catch(() => setMoves(null));
  }, []);
  if (!moves) return null;
  const empty = moves.data.length === 0;
  const tracksNothing = moves.tracking.competitors === 0 && moves.tracking.keywords === 0;

  return (
    <>
      <div className="section-head">
        <h2 className="row" style={{ gap: 10 }}>
          Market moves <span className="live-dot" aria-hidden />
        </h2>
        <Link href="/competitors" className="link-arrow">
          Competitors <ArrowRight size={13} />
        </Link>
      </div>
      {empty ? (
        <div className="card moves-empty">
          <TrendingUp size={18} />
          {tracksNothing ? (
            <span>
              Follow a few competitors and keywords, and Orbitry tells you here when they launch ads, ship updates, change prices or climb the
              rankings. <Link href="/competitors">Add competitors</Link> · <Link href="/aso">Track keywords</Link>
            </span>
          ) : (
            <span className="muted">A quiet two weeks: nothing moved in your market. Orbitry checks every day.</span>
          )}
        </div>
      ) : (
        <div className="card moves">
          {moves.data.map((m, i) => {
            const k = KIND[m.kind];
            const row = (
              <>
                <span className="move-app">
                  {m.locked ? <span className="move-ghost" /> : <AppIcon src={m.iconUrl} name={m.appName} size={32} />}
                  <span className="move-kind" style={{ background: k.color }}>
                    <k.icon size={10} strokeWidth={2.6} color="#0b0b12" />
                  </span>
                </span>
                <span className="move-text">
                  <span className={`ellipsis ${m.locked ? 'move-blur' : ''}`}>
                    {m.locked ? `${k.label} from a competitor you follow` : m.title}
                    {m.mine && <span className="mine-pill">You</span>}
                  </span>
                  <span className="muted move-meta">
                    <span style={{ color: k.color }}>{k.label}</span>
                    {m.detail && !m.locked && <> · {m.detail}</>} · {fmt.ago(m.at)}
                  </span>
                </span>
                {m.locked && <Lock size={13} className="muted" />}
              </>
            );
            return (
              <motion.div key={m.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.04 * i, duration: 0.35 }}>
                {m.href && !m.locked ? (
                  <Link href={m.href} className="move">
                    {row}
                  </Link>
                ) : (
                  <div className={`move ${m.locked ? 'locked' : ''}`}>{row}</div>
                )}
              </motion.div>
            );
          })}
          {moves.lockedCount > 0 && (
            <Link href="/settings/billing" className="moves-unlock">
              <Lock size={13} /> {moves.lockedCount} more move{moves.lockedCount === 1 ? '' : 's'} on Pro <ArrowRight size={13} />
            </Link>
          )}
        </div>
      )}
    </>
  );
}
