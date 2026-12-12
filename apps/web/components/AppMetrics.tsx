'use client';

import { Activity, ArrowDown, ArrowRight, ArrowUp, Coins, Download, Loader2, Megaphone, Route, Wallet, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { BrandLogo } from '@/components/Logo';
import { Sparkline } from '@/components/motion';
import { api, fmt, openConnect } from '@/lib/api';
import { GUIDES } from '@/lib/connector-guides';

export interface Overview {
  window: { from: string; to: string; days: number };
  current: Record<string, number>;
  change: Record<string, number | null>;
  derived: { current: { roas: number | null; cac: number | null; trial_to_paid: number | null } };
}
type Kpi = { key: string; label: string; f: (v?: number | null) => string; derived?: 'roas' | 'trial_to_paid' | 'cpi' | 'arpdau'; inverse?: boolean };
interface Group {
  id: string;
  title: string;
  icon: LucideIcon;
  color: string;
  locked: string;
  sources: string[];
  kpis: Kpi[];
}

/** Metrics grouped by where they come from, so an empty group can say exactly what unlocks it. */
const GROUPS: Group[] = [
  {
    id: 'revenue',
    title: 'Revenue and subscriptions',
    icon: Wallet,
    color: '#34d399',
    locked: 'Revenue, MRR, trials, renewals and refunds, live as purchases happen.',
    sources: ['revenuecat', 'adapty', 'stripe'],
    kpis: [
      { key: 'revenue', label: 'Revenue', f: fmt.usd },
      { key: 'mrr', label: 'MRR', f: fmt.usd },
      { key: 'active_subscriptions', label: 'Active subscriptions', f: fmt.num },
      { key: 'trials_started', label: 'Trials started', f: fmt.num },
      { key: 'new_subscriptions', label: 'New subscriptions', f: fmt.num },
      { key: 'trial_to_paid', label: 'Trial to paid', f: fmt.pct, derived: 'trial_to_paid' },
      { key: 'renewals', label: 'Renewals', f: fmt.num },
      { key: 'refunds', label: 'Refunds', f: fmt.num, inverse: true },
    ],
  },
  {
    id: 'monetization',
    title: 'Ad revenue',
    icon: Coins,
    color: '#2dd4bf',
    locked: 'What the ads shown inside your app earn, per day, platform and country.',
    sources: ['applovin-max', 'admob'],
    kpis: [
      { key: 'ad_revenue', label: 'Ad revenue', f: fmt.usd },
      { key: 'ad_impressions', label: 'Ad impressions', f: fmt.num },
      { key: 'arpdau', label: 'Ad ARPDAU', f: (v) => (v == null ? '–' : `${v.toFixed(3)}`), derived: 'arpdau' },
    ],
  },
  {
    id: 'downloads',
    title: 'Downloads',
    icon: Download,
    color: '#60a5fa',
    locked: 'Daily first-time downloads, re-downloads and uninstalls per country, straight from the stores.',
    sources: ['app-store-connect', 'google-play'],
    kpis: [
      { key: 'installs', label: 'Store installs', f: fmt.num },
      { key: 'redownloads', label: 'Re-downloads', f: fmt.num },
      { key: 'uninstalls', label: 'Uninstalls', f: fmt.num, inverse: true },
    ],
  },
  {
    id: 'ads',
    title: 'Paid acquisition',
    icon: Megaphone,
    color: '#a78bfa',
    locked: 'Spend, installs, CPI and ROAS per campaign, with pause and budget controls.',
    sources: ['meta-ads', 'google-ads', 'tiktok-ads', 'apple-ads', 'applovin-ads', 'unity-ads', 'snapchat-ads'],
    kpis: [
      { key: 'spend', label: 'Ad spend', f: fmt.usd, inverse: true },
      { key: 'ad_installs', label: 'Ad installs', f: fmt.num },
      { key: 'cpi', label: 'CPI', f: (v) => (v == null ? '–' : `$${v.toFixed(2)}`), derived: 'cpi', inverse: true },
      { key: 'roas', label: 'ROAS', f: fmt.ratio, derived: 'roas' },
    ],
  },
  {
    id: 'engagement',
    title: 'Engagement',
    icon: Activity,
    color: '#f472b6',
    locked: 'Daily active users, new users and sessions from your product analytics.',
    sources: ['posthog', 'amplitude', 'mixpanel', 'ga4', 'hardal'],
    kpis: [
      { key: 'active_users', label: 'Daily active users', f: fmt.num },
      { key: 'new_users', label: 'New users', f: fmt.num },
      { key: 'sessions', label: 'Sessions', f: fmt.num },
    ],
  },
  {
    id: 'attribution',
    title: 'Attribution',
    icon: Route,
    color: '#fbbf24',
    locked: 'Which network and campaign each install came from, from your MMP or Orbitry links.',
    sources: ['appsflyer', 'adjust'],
    kpis: [{ key: 'attributed_installs', label: 'Attributed installs', f: fmt.num }],
  },
];

const SERIES = ['ad_revenue', 'ad_impressions', 'revenue', 'mrr', 'active_subscriptions', 'trials_started', 'new_subscriptions', 'renewals', 'refunds', 'installs', 'redownloads', 'uninstalls', 'spend', 'ad_installs', 'active_users', 'new_users', 'sessions', 'attributed_installs'];

export function AppMetrics({
  appId,
  ov,
  platforms,
  connected,
  syncing,
  canWrite,
}: {
  appId: string;
  ov: Overview | null;
  platforms: { ios: boolean; android: boolean };
  /** Providers connected to this app. */
  connected: string[];
  /** Providers connected but not synced yet. */
  syncing: string[];
  canWrite: boolean;
}) {
  const [series, setSeries] = useState<Record<string, number[]>>({});
  useEffect(() => {
    if (!ov) return;
    api<{ data: { date: string; metrics: Record<string, number> }[] }>('/metrics/query', {
      method: 'POST',
      body: { metrics: SERIES, from: ov.window.from, to: ov.window.to, appIds: [appId], groupBy: ['date'] },
    })
      .then((r) => {
        const rows = [...r.data].sort((a, b) => a.date.localeCompare(b.date));
        setSeries(Object.fromEntries(SERIES.map((m) => [m, rows.map((x) => x.metrics[m] ?? 0)])));
      })
      .catch(() => {});
  }, [appId, ov?.window.from, ov?.window.to]);

  if (!ov) return <div className="metric-groups">{[0, 1].map((i) => <div key={i} className="card shimmer" style={{ height: 150 }} />)}</div>;

  const value = (k: Kpi): number | undefined => {
    if (k.derived === 'cpi') return ov.current.ad_installs ? (ov.current.spend ?? 0) / ov.current.ad_installs : undefined;
    // Ad revenue per daily active user: active_users is a daily figure, so average it over the window.
    if (k.derived === 'arpdau') return ov.current.ad_revenue !== undefined && ov.current.active_users ? ov.current.ad_revenue / ov.window.days / ov.current.active_users : undefined;
    if (k.derived) return ov.derived.current[k.derived] ?? undefined;
    return ov.current[k.key];
  };
  const sourcesFor = (g: Group) =>
    g.sources.filter((s) => (s === 'app-store-connect' ? platforms.ios || !platforms.android : s === 'google-play' ? platforms.android : s === 'apple-ads' ? platforms.ios || !platforms.android : true));

  const groups = GROUPS.map((g) => {
    const shown = g.kpis.filter((k) => value(k) !== undefined);

    const waiting = sourcesFor(g).some((s) => syncing.includes(s));
    return { g, shown, waiting };
  });
  const live = groups.filter((x) => x.shown.length);
  const locked = groups.filter((x) => !x.shown.length);

  return (
    <div className="metric-groups">
      {live.map(({ g, shown }, gi) => (
        <motion.section key={g.id} className="metric-group" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: gi * 0.05 } }}>
          <header>
            <span className="mg-icon" style={{ color: g.color, background: `color-mix(in srgb, ${g.color} 14%, transparent)` }}>
              <g.icon size={15} />
            </span>
            <b>{g.title}</b>
            <span className="mg-sources">
              {sourcesFor(g).filter((s) => connected.includes(s)).map((s) => <BrandLogo key={s} id={s} size={18} />)}
            </span>
          </header>
          <div className="mg-kpis">
            {shown.map((k, i) => {
              const v = value(k);
              const change = k.derived ? null : ov.change[k.key];
              const good = change != null && (k.inverse ? change < 0 : change > 0);
              const s = series[k.key];
              return (
                <motion.div key={k.key} className="card kpi mg-kpi" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { delay: gi * 0.05 + i * 0.03 } }}>
                  <div className="label">{k.label}</div>
                  <div className="value">{k.f(v)}</div>
                  {change != null ? (
                    <div className={`delta ${good ? 'up' : 'down'}`}>
                      {change >= 0 ? <ArrowUp size={12} className="ico" /> : <ArrowDown size={12} className="ico" />} {fmt.pct(Math.abs(change))}
                    </div>
                  ) : (
                    <div className="delta muted">{k.derived ? 'for the period' : 'no earlier data'}</div>
                  )}
                  {s && s.some((x) => x) && <Sparkline data={s} id={`m-${appId}-${k.key}`} color={g.color} />}
                </motion.div>
              );
            })}
          </div>
        </motion.section>
      ))}

      {locked.length > 0 && (
        <section className="locked-groups">
          {live.length > 0 && <div className="nav-section" style={{ padding: '6px 0 8px' }}>Unlock more</div>}
          <div className="locked-grid">
            {locked.map(({ g, waiting }, i) => (
              <motion.div key={g.id} className="card locked-group" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.05 + i * 0.05 } }}>
                <div className="lg-ghost" aria-hidden>
                  {g.kpis.slice(0, 3).map((k) => (
                    <div key={k.key} className="lg-ghost-kpi">
                      <span>{k.label}</span>
                      <i />
                      <svg viewBox="0 0 100 24" preserveAspectRatio="none">
                        <path d={`M0 ${16 + (k.key.length % 5)} C 20 ${8 + (k.key.length % 7)}, 35 20, 50 12 S 80 ${4 + (k.key.length % 6)}, 100 9`} fill="none" stroke={g.color} strokeOpacity="0.5" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
                      </svg>
                    </div>
                  ))}
                </div>
                <div className="lg-body">
                  <div className="row" style={{ gap: 9 }}>
                    <span className="mg-icon" style={{ color: g.color, background: `color-mix(in srgb, ${g.color} 14%, transparent)` }}>
                      <g.icon size={15} />
                    </span>
                    <b>{g.title}</b>
                  </div>
                  <p className="muted">{waiting ? 'Connected. The first sync is running; numbers appear here when it finishes.' : g.locked}</p>
                  {waiting ? (
                    <span className="lg-wait"><Loader2 size={13} className="spin-icon" /> Waiting for the first sync</span>
                  ) : (
                    <div className="lg-sources">
                      {sourcesFor(g).map((s) =>
                        canWrite ? (
                          <a key={s} href={`?connect=${s}#connect`} className="lg-source" title={GUIDES[s]?.gives[0]} onClick={(e) => openConnect(e, s)}>
                            <BrandLogo id={s} size={22} />
                            <span>{SOURCE_NAMES[s] ?? s}</span>
                            <ArrowRight size={12} className="lg-arrow" />
                          </a>
                        ) : (
                          <span key={s} className="lg-source"><BrandLogo id={s} size={22} /><span>{SOURCE_NAMES[s] ?? s}</span></span>
                        ),
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        </section>
      )}
      {canWrite && !connected.includes('custom') && (
        <motion.a href="?connect=custom#connect" onClick={(e) => openConnect(e, 'custom')} className="card other-source" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.3 } }}>
          <BrandLogo id="custom" size={30} />
          <div className="grow">
            <b>Using ironSource, Moloco, Mintegral, Liftoff or a spreadsheet?</b>
            <p className="muted">Bring any number in with a Custom source: drop a CSV or push rows from a script.</p>
          </div>
          <ArrowRight size={15} className="muted" />
        </motion.a>
      )}
    </div>
  );
}

const SOURCE_NAMES: Record<string, string> = {
  revenuecat: 'RevenueCat',
  'app-store-connect': 'App Store Connect',
  'google-play': 'Google Play',
  'meta-ads': 'Meta Ads',
  'google-ads': 'Google Ads',
  'tiktok-ads': 'TikTok Ads',
  'apple-ads': 'Apple Ads',
  posthog: 'PostHog',
  amplitude: 'Amplitude',
  ga4: 'Google Analytics',
  appsflyer: 'AppsFlyer',
  'applovin-max': 'AppLovin MAX',
  admob: 'AdMob',
  'applovin-ads': 'AppLovin Ads',
  'unity-ads': 'Unity Ads',
  'snapchat-ads': 'Snapchat Ads',
  adapty: 'Adapty',
  stripe: 'Stripe',
  mixpanel: 'Mixpanel',
  hardal: 'Hardal',
  adjust: 'Adjust',
};
