'use client';

import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import type { PlanInfo } from '@/lib/billing';

/** One plan with its price for the chosen period; used in Settings and on the pricing page. */
export function PlanCard({ plan, index, interval, current, featured, action }: { plan: PlanInfo; index: number; interval: 'month' | 'year'; current?: boolean; featured?: boolean; action: React.ReactNode }) {
  const monthly = interval === 'year' ? plan.price.year / 12 : plan.price.month;
  return (
    <motion.div
      className={`card plan ${featured ? 'featured' : ''} ${current ? 'current' : ''}`}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.07, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
    >
      {featured && <span className="plan-badge">Most popular</span>}
      <h3 style={{ margin: 0 }}>{plan.name}</h3>
      <p className="muted" style={{ margin: '4px 0 16px', fontSize: 13 }}>{plan.tagline}</p>
      <div className="plan-price">
        <motion.span key={`${plan.id}-${interval}`} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
          ${Number.isInteger(monthly) ? monthly : monthly.toFixed(2)}
        </motion.span>
        <span className="muted">/month</span>
      </div>
      <p className="muted" style={{ fontSize: 12, margin: '2px 0 16px', minHeight: 16 }}>
        {plan.price.month === 0 ? 'Free forever' : interval === 'year' ? `$${plan.price.year} billed yearly` : 'Billed monthly'}
      </p>
      {action}
      <ul className="plan-features">
        {plan.features.map((f) => (
          <li key={f}>
            <Check size={14} /> {f}
          </li>
        ))}
      </ul>
    </motion.div>
  );
}
