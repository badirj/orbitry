'use client';

import { motion } from 'motion/react';
import { ArrowRight, Server } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MarketingLayout } from '@/components/Marketing';
import { PlanCard } from '@/components/PlanCard';
import { api } from '@/lib/api';
import type { PlanInfo } from '@/lib/billing';

const COMPARE: [string, string, string, string][] = [
  ['Apps', '1', '3', 'Unlimited'],
  ['Data sources', '3', 'Unlimited', 'Unlimited'],
  ['Competitors followed', '2', '10', 'Unlimited'],
  ['Market moves', 'Latest 5', 'All', 'All'],
  ['Teammates', 'Just you', '3', '10'],
  ['Insights, goals and weekly report', 'Yes', 'Yes', 'Yes'],
  ['Ad changes with guardrails and approvals', 'Yes', 'Yes', 'Yes'],
  ['MCP for AI agents', 'Yes', 'Yes', 'Yes'],
];

export default function PricingPage() {
  const [plans, setPlans] = useState<PlanInfo[]>([]);
  const [interval, setInterval] = useState<'month' | 'year'>('year');
  useEffect(() => {
    api<{ data: PlanInfo[] }>('/plans').then((r) => setPlans(r.data)).catch(() => {});
  }, []);

  return (
    <MarketingLayout>
      <section style={{ textAlign: 'center', paddingTop: 64 }}>
        <motion.h1 className="mk-h2" style={{ fontSize: 'clamp(34px, 5vw, 54px)' }} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
          Simple pricing that grows with you
        </motion.h1>
        <p className="mk-sub">Start free with one app. Upgrade when you add more apps, sources or teammates. Cancel any time.</p>
        <div className="row" style={{ justifyContent: 'center', margin: '30px 0 26px' }}>
          <div className="seg" role="tablist" aria-label="Billing period">
            {(['month', 'year'] as const).map((i) => (
              <button key={i} role="tab" aria-selected={interval === i} className={interval === i ? 'on' : ''} onClick={() => setInterval(i)}>
                {interval === i && <motion.span layoutId="price-interval" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                <span style={{ position: 'relative' }}>{i === 'month' ? 'Monthly' : 'Yearly'}</span>
                {i === 'year' && <span className="save-pill">Save 17%</span>}
              </button>
            ))}
          </div>
        </div>
      </section>
      <div className="plans" style={{ textAlign: 'left' }}>
        {plans.map((p, i) => (
          <PlanCard
            key={p.id}
            plan={p}
            index={i}
            interval={interval}
            featured={p.id === 'pro'}
            action={
              <Link href={p.id === 'free' ? '/login?mode=signup' : `/login?mode=signup&plan=${p.id}`} className={`button plan-btn ${p.id === 'pro' ? 'primary' : ''}`}>
                {p.id === 'free' ? 'Start free' : `Start with ${p.name}`} <ArrowRight size={14} />
              </Link>
            }
          />
        ))}
      </div>
      <p className="muted" style={{ textAlign: 'center', fontSize: 12.5, marginTop: 16 }}>
        Prices in USD, before tax. Paid plans start from Settings after you sign up.
      </p>

      <section className="mk-section" style={{ maxWidth: 860, marginLeft: 'auto', marginRight: 'auto' }}>
        <h2 className="mk-h2" style={{ fontSize: 28 }}>Compare plans</h2>
        <div className="card" style={{ marginTop: 24, padding: 0, overflowX: 'auto' }}>
          <table className="compare">
            <thead>
              <tr>
                <th />
                <th>Free</th>
                <th>Pro</th>
                <th>Studio</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map(([label, ...cells]) => (
                <tr key={label}>
                  <td>{label}</td>
                  {cells.map((c, i) => (
                    <td key={i}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mk-section open-source card">
        <Server size={22} />
        <div className="grow">
          <h3 style={{ margin: 0 }}>Rather host it yourself?</h3>
          <p className="muted" style={{ margin: '4px 0 0' }}>Orbitry is open source. On your own server every feature is included and there are no limits.</p>
        </div>
        <a href="https://github.com/badirj/orbitry" target="_blank" rel="noreferrer" className="button">Self-host guide</a>
      </section>
    </MarketingLayout>
  );
}
