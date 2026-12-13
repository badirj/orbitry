'use client';

import { AlertTriangle, ArrowRight, ChevronDown, CircleHelp, ScrollText, type LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/Logo';

export interface GuideStep {
  title: string;
  body: React.ReactNode;
}

const ease = [0.22, 1, 0.36, 1] as const;

/**
 * Every page's header: the title, one sentence on what the page is for, and a "How this works"
 * strip that is open on the first visit and remembers when it was closed.
 */
export function PageHead({
  title,
  lead,
  guide,
  sources,
  children,
}: {
  title: React.ReactNode;
  lead: React.ReactNode;
  /** Storage key and steps for the "How this works" strip. */
  guide?: { id: string; steps: GuideStep[] };
  /** Brand ids of the services this page reads from, shown as logos. */
  sources?: string[];
  /** Actions on the right: period pickers, buttons. */
  children?: React.ReactNode;
}) {
  const key = guide ? `orbitry:guide:${guide.id}` : null;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // On a phone the steps would push the page's content below the fold, so they start closed there.
    if (key) setOpen(localStorage.getItem(key) === 'open' || (localStorage.getItem(key) !== 'closed' && window.innerWidth >= 700));
  }, [key]);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (key) localStorage.setItem(key, next ? 'open' : 'closed');
  };

  return (
    <header className="page-head">
      <div className="page-head-row">
        <div className="page-head-text">
          <h1>{title}</h1>
          <p className="muted page-lead">
            {lead}
            {sources && sources.length > 0 && (
              <span className="page-sources" aria-label="Data sources">
                {sources.map((s) => <BrandLogo key={s} id={s} size={18} />)}
              </span>
            )}
          </p>
        </div>
        {(children || guide) && (
          <div className="page-head-actions">
            {guide && (
              <button className={`ghost guide-toggle ${open ? 'on' : ''}`} onClick={toggle} aria-expanded={open}>
                <CircleHelp size={14} /> How this works <ChevronDown size={13} className="guide-caret" />
              </button>
            )}
            {children}
          </div>
        )}
      </div>
      <AnimatePresence initial={false}>
        {guide && open && (
          <motion.ol
            className="how-steps"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease }}
          >
            {guide.steps.map((s, i) => (
              <li key={i}>
                <span className="how-n">{i + 1}</span>
                <div>
                  <b>{s.title}</b>
                  <p>{s.body}</p>
                </div>
              </li>
            ))}
          </motion.ol>
        )}
      </AnimatePresence>
    </header>
  );
}

/** A page's numbers told as a few plain sentences, with at most one warning under them. */
export function ShortVersion({
  lines,
  warn,
  title = 'The short version',
  icon: Icon = ScrollText,
}: {
  lines: React.ReactNode[];
  warn?: { text: React.ReactNode; href?: string } | null;
  title?: string;
  icon?: LucideIcon;
}) {
  if (!lines.length) return null;
  const Warn = warn?.href ? Link : 'div';
  return (
    <motion.section className="card summary" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease }}>
      <div className="summary-head">
        <span className="summary-ico"><Icon size={15} /></span>
        <h2>{title}</h2>
      </div>
      <ul className="summary-lines">
        {lines.map((l, i) => (
          <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.07 }}>
            {l}
          </motion.li>
        ))}
      </ul>
      {warn && (
        <Warn href={warn.href as string} className="summary-warn">
          <AlertTriangle size={14} />
          <span className="grow">{warn.text}</span>
          {warn.href && <ArrowRight size={13} />}
        </Warn>
      )}
    </motion.section>
  );
}

/**
 * What an empty page shows instead of zeros: what will appear here, where it comes from
 * (with the services' logos), and the one thing to do next.
 */
export function EmptyGuide({
  icon: Icon,
  title,
  body,
  sources,
  action,
  secondary,
}: {
  icon: LucideIcon;
  title: string;
  body: React.ReactNode;
  sources?: string[];
  action?: { href?: string; label: string; onClick?: () => void };
  secondary?: React.ReactNode;
}) {
  return (
    <motion.div className="empty-guide" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease }}>
      <div className="empty-guide-art" aria-hidden>
        <span className="empty-guide-ico"><Icon size={22} /></span>
        {sources && sources.length > 0 && (
          <span className="empty-guide-logos">
            {sources.map((s, i) => (
              <motion.span key={s} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.15 + i * 0.06, type: 'spring', stiffness: 420, damping: 24 }}>
                <BrandLogo id={s} size={30} />
              </motion.span>
            ))}
          </span>
        )}
      </div>
      <b>{title}</b>
      <p>{body}</p>
      {(action || secondary) && (
        <div className="row" style={{ gap: 8, justifyContent: 'center', marginTop: 6 }}>
          {action &&
            (action.href ? (
              <Link href={action.href} className="button primary">
                {action.label} <ArrowRight size={13} />
              </Link>
            ) : (
              <button className="primary" onClick={action.onClick}>{action.label}</button>
            ))}
          {secondary}
        </div>
      )}
    </motion.div>
  );
}
