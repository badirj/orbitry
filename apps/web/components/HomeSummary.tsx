'use client';

import { AlertTriangle, ArrowRight, ScrollText } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';

interface Kpi { total: number; previous: number; series: number[] }
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const num = (n: number) => Math.round(n).toLocaleString('en-US');

function Trend({ now, before, inverse }: { now: number; before: number; inverse?: boolean }) {
  if (!before) return null;
  const pct = ((now - before) / before) * 100;
  if (Math.abs(pct) < 0.5) return <>, about the same as before</>;
  const good = inverse ? pct < 0 : pct > 0;
  return (
    <>
      , <span className={`trend ${good ? 'up' : 'down'}`}>{pct > 0 ? 'up' : 'down'} {Math.abs(pct).toFixed(pct > -10 && pct < 10 ? 1 : 0)}%</span>
    </>
  );
}

/** Home's numbers told as a few plain sentences, so nobody has to decode the cards. */
export function HomeSummary({ kpis, days, scope, apps }: { kpis: Record<string, Kpi>; days: number; scope: string | null; apps: { name: string; revenue: number }[] }) {
  const { revenue, spend, installs, trials_started: trials } = kpis;
  const lines: React.ReactNode[] = [];
  const who = scope ?? 'Your apps';

  if (revenue?.total) {
    lines.push(
      <>
        {who} made <b className="n green">{usd(revenue.total)}</b> in the last {days} days
        <Trend now={revenue.total} before={revenue.previous} />.
      </>,
    );
  }
  if (spend?.total) {
    const roas = (revenue?.total ?? 0) / spend.total;
    lines.push(
      <>
        You spent <b className="n violet">{usd(spend.total)}</b> on ads, and made <b className="n cyan">${roas.toFixed(2)}</b> for every $1 of it.{' '}
        {roas >= 1 ? <span className="muted">The ads pay for themselves.</span> : <span className="muted">The ads cost more than they bring in so far.</span>}
      </>,
    );
  }
  if (installs?.total) {
    lines.push(
      <>
        <b className="n pink">{num(installs.total)}</b> people installed
        <Trend now={installs.total} before={installs.previous} />
        {trials?.total ? (
          <>
            , and <b className="n amber">{num(trials.total)}</b> started a free trial
          </>
        ) : null}
        .
      </>,
    );
  }
  const earning = apps.filter((a) => a.revenue > 0);
  if (!scope && earning.length > 1 && revenue?.total) {
    const top = earning.reduce((a, b) => (b.revenue > a.revenue ? b : a));
    lines.push(
      <>
        <b>{top.name}</b> brought in {Math.round((top.revenue / revenue.total) * 100)}% of the revenue.
      </>,
    );
  }

  // One plain warning when ad spend is growing much faster than revenue.
  const growth = (k?: Kpi) => (k?.previous ? (k.total - k.previous) / k.previous : null);
  const gs = growth(spend);
  const gr = growth(revenue);
  const warn = gs !== null && gr !== null && gs > 0.15 && gs - gr > 0.15;

  if (!lines.length) return null;
  return (
    <motion.section className="card summary" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
      <div className="summary-head">
        <span className="summary-ico"><ScrollText size={15} /></span>
        <h2>The short version</h2>
      </div>
      <ul className="summary-lines">
        {lines.map((l, i) => (
          <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.07 }}>
            {l}
          </motion.li>
        ))}
      </ul>
      {warn && (
        <Link href="/performance" className="summary-warn">
          <AlertTriangle size={14} />
          <span className="grow">
            Ad spend grew {Math.round(gs! * 100)}% while revenue {gr! >= 0 ? `grew ${Math.round(gr! * 100)}%` : `fell ${Math.round(-gr! * 100)}%`}. See which campaigns drove it.
          </span>
          <ArrowRight size={13} />
        </Link>
      )}
    </motion.section>
  );
}
