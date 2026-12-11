'use client';

import { Flame, Target, TrendingDown, TrendingUp, Unplug } from 'lucide-react';

export interface InsightLite {
  id: string;
  appId: string | null;
  kind: 'anomaly' | 'fatigue' | 'stale' | 'goal';
  severity: 'good' | 'info' | 'warn' | 'bad';
  title: string;
  body: string;
  data: { change?: number };
  detectedAt: string;
}

/** Trend arrow for anomalies, flame for fatigue, unplug for data health; tinted by severity. */
export function InsightIcon({ i, size = 16 }: { i: Pick<InsightLite, 'kind' | 'severity' | 'data'>; size?: number }) {
  const Icon = i.kind === 'fatigue' ? Flame : i.kind === 'stale' ? Unplug : i.kind === 'goal' ? Target : (i.data.change ?? 0) >= 0 ? TrendingUp : TrendingDown;
  return (
    <span className={`sev-icon ${i.severity}`}>
      <Icon size={size} />
    </span>
  );
}
