'use client';

import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Bot, Lightbulb, Rocket, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useBilling } from '@/lib/billing';
import { unseenChanges } from '@/lib/changelog';

const AI_SEEN = 'orbitry:ai-seen';

/** The quiet row of product links at the bottom of the sidebar, and the upgrade card on Free. */
export function SideExtras({ path }: { path: string }) {
  const billing = useBilling();
  const [unseen, setUnseen] = useState(0);
  const [aiNew, setAiNew] = useState(false);
  useEffect(() => {
    const read = () => {
      setUnseen(unseenChanges());
      setAiNew(!window.localStorage.getItem(AI_SEEN));
    };
    read();
    if (path === '/agents') {
      window.localStorage.setItem(AI_SEEN, '1');
      setAiNew(false);
    }
    window.addEventListener('orbitry:changelog-seen', read);
    return () => window.removeEventListener('orbitry:changelog-seen', read);
  }, [path]);

  const free = billing?.cloud && billing.plan === 'free';
  return (
    <div className="side-extras">
      {free && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <Link href="/settings/billing" className="upgrade-card">
            <span className="upgrade-glow" aria-hidden />
            <Rocket size={15} />
            <span className="grow">
              <b>Upgrade to Pro</b>
              <span>3 apps, every source and market move</span>
            </span>
            <ArrowRight size={14} />
          </Link>
        </motion.div>
      )}
      <Link href="/changelog" className={`side-extra ${path === '/changelog' ? 'on' : ''}`}>
        <Sparkles size={14} /> What&apos;s new
        {unseen > 0 && <span className="count">{unseen}</span>}
      </Link>
      <a href="https://github.com/badirj/orbitry/issues/new?labels=idea&title=Idea%3A%20" target="_blank" rel="noreferrer" className="side-extra">
        <Lightbulb size={14} /> Request a feature
      </a>
      <Link href="/agents" className={`side-extra ${path === '/agents' ? 'on' : ''}`}>
        <Bot size={14} /> Connect AI
        {aiNew && <span className="new-pill">New</span>}
      </Link>
    </div>
  );
}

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
