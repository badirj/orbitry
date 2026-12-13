'use client';

import { AnimatePresence, motion } from 'motion/react';
import { Rocket, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useBilling } from '@/lib/billing';

/** Shown when the server refuses something because of the plan (HTTP 402). */
export function UpgradeDialog() {
  const billing = useBilling();
  const [limit, setLimit] = useState<{ message?: string; upgradeTo?: string | null } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setLimit((e as CustomEvent).detail ?? {});
    window.addEventListener('orbitry:upgrade', on);
    return () => window.removeEventListener('orbitry:upgrade', on);
  }, []);
  const next = billing?.plans.find((p) => p.id === (limit?.upgradeTo ?? 'pro'));
  return (
    <AnimatePresence>
      {limit && (
        <>
          <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setLimit(null)} />
          <motion.div
            className="upgrade-modal card"
            role="dialog"
            aria-modal="true"
            aria-label="Upgrade your plan"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          >
            <button className="icon-btn upgrade-close" onClick={() => setLimit(null)} aria-label="Close">
              <X size={16} />
            </button>
            <span className="upgrade-icon"><Rocket size={20} /></span>
            <h2 style={{ margin: '14px 0 6px' }}>You have reached your plan&apos;s limit</h2>
            <p className="muted" style={{ margin: 0 }}>{limit.message}</p>
            {next && (
              <ul className="upgrade-features">
                {next.features.slice(0, 4).map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
            <div className="row" style={{ gap: 10, marginTop: 20 }}>
              <Link href="/settings/billing" className="button primary" onClick={() => setLimit(null)}>
                {next ? `See ${next.name}` : 'See plans'}
                {next && next.price.month > 0 && <span style={{ opacity: 0.75, fontWeight: 500 }}>${next.price.month}/mo</span>}
              </Link>
              <button className="ghost" onClick={() => setLimit(null)}>Not now</button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
