'use client';

import { ArrowRight, Loader2, Star } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { AppIcon, BrandLogo } from '@/components/Logo';
import { api } from '@/lib/api';

export interface StoreApp {
  iosAppStoreId: string;
  name: string;
  sellerName: string | null;
  iconUrl: string | null;
  category: string | null;
  rating: number | null;
  ratingCount: number | null;
}
const compact = (n: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export interface PlayApp { androidPackage: string; name: string; sellerName: string | null; iconUrl: string | null; category: string | null; rating: number | null; ratingCount: number | null }
export type Hit = { key: string; name: string; iconUrl: string | null; sellerName: string | null; category: string | null; rating: number | null; ratingCount: number | null; sub: string };

/** Search one store as you type. iOS uses the iTunes Search API; Play takes a name, package or URL. */
function useStoreSearch(store: 'ios' | 'android', q: string) {
  const [results, setResults] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setResults(null);
    const t = setTimeout(() => {
      setBusy(true);
      const req =
        store === 'ios'
          ? api<{ data: StoreApp[] }>(`/intel/lookup?q=${encodeURIComponent(q.trim())}`).then((r) =>
              r.data.map((a) => ({ ...a, key: a.iosAppStoreId, sub: `App Store #${a.iosAppStoreId}` })),
            )
          : api<{ data: PlayApp[] }>(`/intel/play-lookup?q=${encodeURIComponent(q.trim())}`).then((r) => r.data.map((a) => ({ ...a, key: a.androidPackage, sub: a.androidPackage })));
      req
        .then((r) => (setResults(r), setError(null)))
        .catch((e) => setError(e.message))
        .finally(() => setBusy(false));
    }, store === 'ios' ? 350 : 550);
    return () => clearTimeout(t);
  }, [q, store]);
  return { results, busy, error };
}

export function StoreSearch({ store, initial = '', picking, onPick }: { store: 'ios' | 'android'; initial?: string; picking: string | null; onPick: (h: Hit) => void }) {
  const [q, setQ] = useState(initial);
  const { results, busy, error } = useStoreSearch(store, q);
  return (
    <>
      <div className="big-search">
        <BrandLogo id={store === 'ios' ? 'app-store-connect' : 'google-play'} size={26} />
        <input
          autoFocus
          placeholder={store === 'ios' ? 'Search the App Store by app name' : 'App name, package (com.company.app) or Play Store link'}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {busy && <Loader2 size={18} className="spin-icon" />}
      </div>
      <div className="store-results">
        <AnimatePresence initial={false}>
          {results?.map((a, i) => (
            <motion.button
              key={a.key}
              className="store-result"
              disabled={!!picking}
              onClick={() => onPick(a)}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transition: { delay: i * 0.03 } }}
              exit={{ opacity: 0 }}
              layout
            >
              <AppIcon src={a.iconUrl} name={a.name} size={48} />
              <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                <div className="ellipsis" style={{ fontWeight: 600 }}>{a.name}</div>
                <div className="muted ellipsis" style={{ fontSize: 12.5 }}>{[a.sellerName, a.category].filter(Boolean).join(' · ')}</div>
                <div className="row" style={{ gap: 10, fontSize: 12 }}>
                  {a.rating != null && (
                    <span style={{ color: 'var(--warn)' }}>
                      <Star size={11} className="ico" fill="currentColor" /> {a.rating} <span className="muted">({compact(a.ratingCount ?? 0)})</span>
                    </span>
                  )}
                  <code className="muted ellipsis" style={{ fontSize: 11.5 }}>{a.sub}</code>
                </div>
              </div>
              <span className="pick">{picking === a.key ? <Loader2 size={16} className="spin-icon" /> : <>This is mine <ArrowRight size={14} /></>}</span>
            </motion.button>
          ))}
        </AnimatePresence>
        {results && results.length === 0 && <p className="muted">No results on {store === 'ios' ? 'the App Store' : 'Google Play'}. Try another name{store === 'android' ? ', or paste the package name' : ''}.</p>}
        {error && <p className="error">{error}</p>}
      </div>
    </>
  );
}

