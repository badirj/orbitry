'use client';

import { motion } from 'motion/react';
import { CreditCard, ExternalLink, Loader2, Server } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { billingChanged, useBilling, type Billing, type LimitKey } from '@/lib/billing';
import { PlanCard } from '@/components/PlanCard';

const LIMIT_LABEL: Record<LimitKey, string> = { apps: 'Apps', connections: 'Data sources', members: 'Teammates', competitors: 'Competitors' };

export default function BillingPage() {
  return <Shell>{(me) => <BillingBody isOwner={me.workspaces?.find((w) => w.id === me.workspaceId)?.role === 'owner'} />}</Shell>;
}

function BillingBody({ isOwner }: { isOwner: boolean }) {
  const billing = useBilling();
  const toast = useToast();
  const [interval, setInterval] = useState<'month' | 'year'>('year');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('checkout') === 'done') {
      toast('ok', 'Thanks! Your plan is active. It can take a few seconds to show here.');
      window.history.replaceState(null, '', '/settings/billing');
      // Stripe's event can land a moment after the redirect.
      const t = setTimeout(billingChanged, 2500);
      return () => clearTimeout(t);
    }
  }, []);

  async function go(path: string, body?: unknown, key = path) {
    setBusy(key);
    try {
      const { url } = await api<{ url: string }>(path, { method: 'POST', body });
      window.location.href = url;
    } catch (e) {
      toast('err', (e as Error).message);
      setBusy(null);
    }
  }

  if (!billing) return <h1>Plan and billing</h1>;
  if (!billing.cloud) return <SelfHosted billing={billing} />;
  const current = billing.plans.find((p) => p.id === billing.plan)!;
  const over = (Object.keys(LIMIT_LABEL) as LimitKey[]).filter((k) => billing.limits[k] !== null && billing.usage[k] > billing.limits[k]!);

  return (
    <>
      <h1>Plan and billing</h1>
      <p className="muted" style={{ marginTop: -6 }}>
        You are on <b style={{ color: 'var(--text)' }}>{current.name}</b>
        {billing.status && billing.plan !== 'free' && billing.renewsAt
          ? `, ${billing.cancelsAtPeriodEnd ? 'ending' : 'renewing'} on ${new Date(billing.renewsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`
          : ''}
        .{billing.status === 'past_due' && <span className="error"> The last payment failed: update the card to keep the plan.</span>}
      </p>
      {over.length > 0 && (
        <p className="error" role="status" style={{ marginTop: -4 }}>
          You use more than {current.name} includes ({over.map((k) => `${LIMIT_LABEL[k].toLowerCase()}: ${billing.usage[k]} of ${billing.limits[k]}`).join(', ')}). What you have keeps working;
          adding more needs a bigger plan or removing some first.
        </p>
      )}

      <div className="card usage-card">
        {(Object.keys(LIMIT_LABEL) as LimitKey[]).map((k) => {
          const max = billing.limits[k];
          const used = billing.usage[k];
          const pct = max === null ? 0 : Math.min(100, (used / Math.max(max, 1)) * 100);
          return (
            <div key={k} className="usage">
              <div className="row" style={{ justifyContent: 'space-between', fontSize: 12.5 }}>
                <span className="muted">{LIMIT_LABEL[k]}</span>
                <span>
                  <b>{used}</b>
                  <span className="muted"> / {max ?? 'unlimited'}</span>
                </span>
              </div>
              <div className="usage-bar">
                <motion.span initial={{ width: 0 }} animate={{ width: `${max === null ? 6 : pct}%` }} className={pct >= 100 ? 'full' : ''} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
              </div>
            </div>
          );
        })}
        {billing.hasBillingAccount && isOwner && (
          <button className="ghost" onClick={() => go('/billing/portal', undefined, 'portal')} disabled={!!busy} style={{ alignSelf: 'center' }}>
            {busy === 'portal' ? <Loader2 size={14} className="spin-icon" /> : <CreditCard size={14} />} Invoices, card and cancel <ExternalLink size={12} />
          </button>
        )}
      </div>

      <div className="row" style={{ justifyContent: 'center', margin: '28px 0 18px' }}>
        <div className="seg" role="tablist" aria-label="Billing period">
          {(['month', 'year'] as const).map((i) => (
            <button key={i} role="tab" aria-selected={interval === i} className={interval === i ? 'on' : ''} onClick={() => setInterval(i)}>
              {interval === i && <motion.span layoutId="interval-pill" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              <span style={{ position: 'relative' }}>{i === 'month' ? 'Monthly' : 'Yearly'}</span>
              {i === 'year' && <span className="save-pill">Save 17%</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="plans">
        {billing.plans.map((p, i) => (
          <PlanCard
            key={p.id}
            plan={p}
            index={i}
            interval={interval}
            current={p.id === billing.plan}
            featured={p.id === 'pro'}
            action={
              p.id === billing.plan ? (
                <button disabled className="plan-btn">Your plan</button>
              ) : p.id === 'free' ? (
                billing.hasBillingAccount && isOwner ? (
                  <button className="plan-btn ghost" onClick={() => go('/billing/portal', undefined, 'portal')}>Downgrade in the portal</button>
                ) : null
              ) : !isOwner ? (
                <button disabled className="plan-btn">Ask the owner to upgrade</button>
              ) : billing.plan !== 'free' ? (
                <button className="plan-btn ghost" onClick={() => go('/billing/portal', undefined, 'portal')} disabled={!!busy}>Switch in the portal</button>
              ) : !p.available ? (
                <button disabled className="plan-btn">Not on sale yet</button>
              ) : (
                <button className={`plan-btn ${p.id === 'pro' ? 'primary' : ''}`} onClick={() => go('/billing/checkout', { plan: p.id, interval }, p.id)} disabled={!!busy}>
                  {busy === p.id ? <Loader2 size={14} className="spin-icon" /> : null} Choose {p.name}
                </button>
              )
            }
          />
        ))}
      </div>
      <p className="muted" style={{ textAlign: 'center', fontSize: 12, marginTop: 18 }}>
        Prices in USD, before tax. Payments by Stripe. Cancel any time: the plan runs to the end of the period you paid for.
      </p>
    </>
  );
}

function SelfHosted({ billing }: { billing: Billing }) {
  return (
    <>
      <h1>Plan and billing</h1>
      <div className="card row" style={{ gap: 14, alignItems: 'flex-start', maxWidth: 640 }}>
        <span className="upgrade-icon"><Server size={18} /></span>
        <div>
          <b>Self-hosted: everything is included</b>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            This server runs Orbitry on your own infrastructure, so there are no plans or limits. You use {billing.usage.apps} apps,{' '}
            {billing.usage.connections} sources and {billing.usage.competitors} competitors.
          </p>
        </div>
      </div>
    </>
  );
}
