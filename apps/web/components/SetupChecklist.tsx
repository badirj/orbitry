'use client';

import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Bell, Bot, Check, ChevronDown, Crosshair, Download, Megaphone, Smartphone, Target, Users, Wallet, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

type StepId = 'app' | 'store' | 'revenue' | 'growth' | 'goal' | 'watch' | 'alerts' | 'agent' | 'team';
interface Status {
  steps: { id: StepId; done: boolean; optional: boolean }[];
  done: number;
  total: number;
}
interface App {
  id: string;
  iosAppStoreId?: string | null;
  androidPackage?: string | null;
}

const STEPS: Record<StepId, { title: string; body: string; icon: LucideIcon; cta: string; href: (app: App | null) => string }> = {
  app: { title: 'Add your app', body: 'Find it on the App Store or Google Play. Name, icon and store ids come in on their own.', icon: Smartphone, cta: 'Add app', href: () => '/welcome' },
  store: {
    title: 'Connect your store',
    body: 'Daily downloads and reviews from App Store Connect or Google Play Console.',
    icon: Download,
    cta: 'Connect',
    href: (a) => (a ? `/apps/${a.id}?connect=${a.androidPackage && !a.iosAppStoreId ? 'google-play' : 'app-store-connect'}#connect` : '/welcome'),
  },
  revenue: { title: 'Connect RevenueCat', body: 'Revenue, MRR, trials, renewals and refunds, live as they happen.', icon: Wallet, cta: 'Connect', href: (a) => (a ? `/apps/${a.id}?connect=revenuecat#connect` : '/welcome') },
  growth: { title: 'Add ads and analytics', body: 'Meta, Google, TikTok or Apple ads for spend and ROAS; PostHog, Amplitude or GA4 for active users.', icon: Megaphone, cta: 'Pick sources', href: (a) => (a ? `/apps/${a.id}#connect` : '/connectors') },
  goal: { title: 'Set a monthly goal', body: 'A revenue or install target with a forecast, so Orbitry can warn you early.', icon: Target, cta: 'Set goal', href: () => '/goals' },
  watch: { title: 'Track keywords or a competitor', body: 'Daily App Store ranks and listing changes, no keys needed.', icon: Crosshair, cta: 'Start tracking', href: () => '/aso' },
  alerts: { title: 'Send alerts to Slack', body: 'Anomalies, goals at risk and the Monday report, where your team already is.', icon: Bell, cta: 'Add webhook', href: () => '/settings/guardrails' },
  agent: { title: 'Connect an AI agent', body: 'Ask Claude, Cursor or any MCP client about your numbers and let it draft changes.', icon: Bot, cta: 'Connect', href: () => '/agents' },
  team: { title: 'Invite your team', body: 'Admins can change things; members see everything read-only.', icon: Users, cta: 'Invite', href: () => '/settings/team' },
};

const HIDE_KEY = 'orbitry:setup:hidden';

/** Getting-started list on Home. Hides itself once everything is done, or when dismissed. */
export function SetupChecklist({ app, canWrite, compact = false }: { app: App | null; canWrite: boolean; compact?: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [hidden, setHidden] = useState(true);
  const [showDone, setShowDone] = useState(false);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    setHidden(localStorage.getItem(HIDE_KEY) === '1');
    api<Status>('/setup').then(setStatus).catch(() => {});
  }, []);
  if (!status || hidden || !canWrite || status.done === status.total) return null;

  const next = status.steps.find((s) => !s.done);
  const allOpen = status.steps.filter((s) => !s.done);
  // Once numbers are flowing, the list shrinks to the next step so it does not push them down.
  const open = compact && !showAll ? allOpen.slice(0, 1) : allOpen;
  const done = status.steps.filter((s) => s.done);
  const pct = status.done / status.total;
  const R = 22;
  const C = 2 * Math.PI * R;

  return (
    <motion.section className={`card setup ${compact ? 'compact' : ''}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 28 }}>
      <header className="setup-head">
        <svg width="56" height="56" viewBox="0 0 56 56" className="setup-ring" aria-hidden>
          <circle cx="28" cy="28" r={R} fill="none" style={{ stroke: 'rgba(var(--ink),0.08)' }} strokeWidth="5" />
          <motion.circle
            cx="28"
            cy="28"
            r={R}
            fill="none"
            stroke="url(#setup-grad)"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={C}
            initial={{ strokeDashoffset: C }}
            animate={{ strokeDashoffset: C * (1 - pct) }}
            transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1], delay: 0.15 }}
            transform="rotate(-90 28 28)"
          />
          <defs>
            <linearGradient id="setup-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#8b7bff" />
              <stop offset="1" stopColor="#34d399" />
            </linearGradient>
          </defs>
          <text x="28" y="32" textAnchor="middle" fontSize="12.5" fontWeight="650" fill="currentColor">
            {status.done}/{status.total}
          </text>
        </svg>
        <div className="grow">
          <h2>Get Orbitry set up</h2>
          <p className="muted">{next ? `Next: ${STEPS[next.id].title.toLowerCase()}. Each step takes a few minutes and unlocks more of the dashboard.` : ''}</p>
        </div>
        <button
          className="ghost icon-btn"
          aria-label="Hide the setup list"
          title="Hide"
          onClick={() => {
            localStorage.setItem(HIDE_KEY, '1');
            setHidden(true);
          }}
        >
          <X size={16} />
        </button>
      </header>

      <ol className="setup-list">
        <AnimatePresence initial={false}>
          {open.map((s, i) => {
            const st = STEPS[s.id];
            const isNext = s.id === next?.id;
            return (
              <motion.li
                key={s.id}
                layout
                className={`setup-step ${isNext ? 'next' : ''}`}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0, transition: { delay: 0.05 * i } }}
                exit={{ opacity: 0, height: 0 }}
              >
                <span className="setup-icon">
                  <st.icon size={16} />
                </span>
                <div className="grow">
                  <b>
                    {st.title}
                    {s.optional && <span className="setup-opt">optional</span>}
                  </b>
                  <p className="muted">{st.body}</p>
                </div>
                <Link href={st.href(app)} className={`button ${isNext ? 'primary' : ''} setup-cta`}>
                  {st.cta} <ArrowRight size={13} />
                </Link>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>

      {compact && allOpen.length > 1 && (
        <button className="ghost setup-toggle setup-more" onClick={() => setShowAll(!showAll)} aria-expanded={showAll}>
          <ChevronDown size={14} className={showAll ? 'rot' : ''} /> {showAll ? 'Show only the next step' : `Show the other ${allOpen.length - 1} steps`}
        </button>
      )}
      {done.length > 0 && (!compact || showAll) && (
        <>
          <button className="ghost setup-toggle" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
            <ChevronDown size={14} className={showDone ? 'rot' : ''} /> {done.length} done
          </button>
          <AnimatePresence>
            {showDone && (
              <motion.ul className="setup-done" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                {done.map((s) => (
                  <li key={s.id}>
                    <span className="setup-check">
                      <Check size={12} strokeWidth={3} />
                    </span>
                    {STEPS[s.id].title}
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </>
      )}
    </motion.section>
  );
}
