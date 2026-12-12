'use client';

import { useEffect, useState } from 'react';
import { api } from './api';

export type PlanId = 'free' | 'pro' | 'studio';
export type LimitKey = 'apps' | 'connections' | 'members' | 'competitors';

export interface PlanInfo {
  id: PlanId;
  name: string;
  tagline: string;
  price: { month: number; year: number };
  limits: Record<LimitKey, number | null>;
  features: string[];
  available: boolean;
}

export interface Billing {
  cloud: boolean;
  canPurchase: boolean;
  plan: PlanId;
  status: string | null;
  interval: 'month' | 'year' | null;
  renewsAt: string | null;
  cancelsAtPeriodEnd: boolean;
  hasBillingAccount: boolean;
  limits: Record<LimitKey, number | null>;
  usage: Record<LimitKey, number>;
  plans: PlanInfo[];
}

let cached: Billing | null = null;

/** The workspace's plan and usage; refreshed when something announces a change. */
export function useBilling() {
  const [billing, setBilling] = useState<Billing | null>(cached);
  useEffect(() => {
    const load = () => api<Billing>('/billing').then((b) => setBilling((cached = b))).catch(() => {});
    load();
    window.addEventListener('orbitry:billing', load);
    return () => window.removeEventListener('orbitry:billing', load);
  }, []);
  return billing;
}

export const billingChanged = () => window.dispatchEvent(new Event('orbitry:billing'));
