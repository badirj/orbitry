'use client';

import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Bot,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  Crosshair,
  GitBranch,
  Megaphone,
  Package,
  Search,
  ShieldCheck,
  Star,
  TrendingUp,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MarketingLayout } from '@/components/Marketing';
import { BrandLogo } from '@/components/Logo';
import { CountUp, Sparkline } from '@/components/motion';
import { api } from '@/lib/api';

const SOURCES = [
  'app-store-connect', 'google-play', 'revenuecat', 'adapty', 'stripe', 'meta-ads', 'google-ads', 'tiktok-ads', 'apple-ads',
  'applovin-max', 'admob', 'applovin-ads', 'unity-ads', 'snapchat-ads', 'appsflyer', 'adjust', 'posthog', 'amplitude', 'mixpanel',
  'ga4', 'hardal', 'instagram', 'youtube', 'tiktok-content', 'postiz', 'claude',
];

/** Illustration data for the hero. Made-up apps, not customers. */
const DEMO_MOVES: { icon: LucideIcon; color: string; text: string; when: string }[] = [
  { icon: Megaphone, color: '#f472b6', text: 'Calmly launched 4 new ads', when: 'just now' },
  { icon: TrendingUp, color: '#34d399', text: 'Your app climbed 27 spots for "habit tracker"', when: '12 min ago' },
  { icon: Package, color: '#60a5fa', text: 'Tempo Run shipped version 3.2', when: '1 h ago' },
  { icon: Star, color: '#fb923c', text: 'Pocket Habit gained 1.4K ratings in a day', when: '3 h ago' },
  { icon: Trophy, color: '#facc15', text: 'Your app entered the top 10 for "streak"', when: '5 h ago' },
  { icon: Megaphone, color: '#f472b6', text: 'Tempo Run changed its screenshots', when: 'yesterday' },
];

const FEATURES: { icon: LucideIcon; title: string; body: string; color: string }[] = [
  { icon: ChartNoAxesCombined, title: 'Every number, by source', body: 'Revenue, installs, spend, ad revenue and active users from the stores, ad networks and SDKs you already use, side by side, every day.', color: '#8b7bff' },
  { icon: Crosshair, title: 'Market moves', body: 'Know the day a competitor launches ads, ships an update, changes its price or screenshots, or climbs past you on a keyword.', color: '#f472b6' },
  { icon: Megaphone, title: 'Ads with guardrails', body: 'See ROAS and CPI per campaign and ad, pause losers and move budget, with limits and approvals so nothing runs away.', color: '#fb923c' },
  { icon: CalendarDays, title: 'Content that ships', body: 'Plan, write and publish to TikTok, Instagram and YouTube from one calendar, then see which posts actually brought installs.', color: '#22d3ee' },
  { icon: Search, title: 'App Store keywords', body: 'Daily ranks with difficulty for you and your competitors, and the history of every listing change.', color: '#34d399' },
  { icon: Bot, title: 'Your AI, connected', body: 'Ask Claude, Cursor or any MCP client about your apps. Orbitry is an MCP server, with the same guardrails as the dashboard.', color: '#a78bfa' },
];

const FAQ: [string, string][] = [
  ['Which stores and tools does Orbitry read?', 'App Store Connect, Google Play, RevenueCat, Adapty, Stripe, Meta, Google, TikTok, Apple, AppLovin, Unity and Snapchat ads, AdMob, AppsFlyer, Adjust, PostHog, Amplitude, Mixpanel, GA4 and Hardal. Anything else comes in through a CSV or a push API.'],
  ['Are the numbers estimates?', 'No. Orbitry reads your own accounts, so the numbers are the ones your stores, networks and revenue tools report, refreshed every hour. Only competitor activity comes from public sources.'],
  ['Can Orbitry change my ads on its own?', 'Only within limits you set: daily budget caps, a maximum change per day, and approvals for anything bigger. Every change is logged.'],
  ['Where is my data?', 'Your credentials are encrypted at rest and used only to read your data. You can delete a connection, an app or the whole workspace at any time.'],
  ['Can I host it myself?', 'Yes. Orbitry is open source. Run it with Docker on your own server for free, with no plan limits.'],
];

export default function SitePage() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // The product page belongs to the hosted service; a self-hosted server opens its sign-in instead.
    const preview = new URLSearchParams(window.location.search).has('preview');
    api<{ cloud: boolean }>('/auth/options')
      .then((o) => (o.cloud || preview ? setReady(true) : window.location.replace('/login')))
      .catch(() => setReady(true));
  }, []);
  if (!ready) return <div className="mk" />;

  return (
    <MarketingLayout>
      <section className="hero">
        <motion.a href="#moves" className="hero-chip" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <span className="live-dot" /> New: market moves on your home screen <ArrowRight size={12} />
        </motion.a>
        <motion.h1 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
          Grow every app
          <br />
          <span className="grad-text">from one place.</span>
        </motion.h1>
        <motion.p className="hero-lead" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, duration: 0.6 }}>
          Orbitry brings your stores, ad networks, revenue and socials into one dashboard, tells you what changed, and lets you act on it, or let your AI agent do it with guardrails.
        </motion.p>
        <motion.div className="hero-cta" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}>
          <Link href="/login?mode=signup" className="button primary hero-btn">
            Start free <ArrowRight size={15} />
          </Link>
          <Link href="/pricing" className="button hero-btn">See pricing</Link>
        </motion.div>
        <p className="muted hero-note">Free for one app. No card needed.</p>
        <HeroShot />
      </section>

      <section className="logos-band" aria-label="Works with">
        <p className="muted">Reads the {SOURCES.length - 1} tools mobile teams already use</p>
        <div className="marquee">
          <div className="marquee-track">
            {[...SOURCES, ...SOURCES].map((id, i) => (
              <span key={`${id}-${i}`} className="marquee-item">
                <BrandLogo id={id} size={34} />
              </span>
            ))}
          </div>
        </div>
      </section>

      <section id="features" className="mk-section">
        <h2 className="mk-h2">Everything growth needs, nothing it does not</h2>
        <p className="mk-sub">Built for indie developers and small studios who do growth themselves, between shipping features.</p>
        <div className="feature-grid">
          {FEATURES.map((f, i) => (
            <motion.div
              key={f.title}
              className="card feature"
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ delay: (i % 3) * 0.07, duration: 0.5 }}
              whileHover={{ y: -3 }}
            >
              <span className="feature-icon" style={{ color: f.color, background: `${f.color}1f` }}>
                <f.icon size={18} />
              </span>
              <h3>{f.title}</h3>
              <p className="muted">{f.body}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section id="moves" className="mk-section split">
        <div>
          <span className="eyebrow">Market moves</span>
          <h2 className="mk-h2 left">Your competitors move. You hear about it first.</h2>
          <p className="mk-sub left">
            Follow the apps you compete with and the keywords you care about. Orbitry checks the stores and the ad libraries every day and writes down what changed, so Monday starts with what matters.
          </p>
          <ul className="ticks">
            <li><Check size={15} /> New ads, with the creatives</li>
            <li><Check size={15} /> Updates, prices, names and screenshots</li>
            <li><Check size={15} /> Rating spikes and keyword climbs</li>
          </ul>
        </div>
        <MovesTicker />
      </section>

      <section className="mk-section split reverse">
        <div className="agent-card card">
          <div className="agent-line user">Which campaign wasted the most money last week?</div>
          <div className="agent-line ai">
            <b>TikTok · Spring UGC</b> spent $1,240 for 96 installs ($12.90 each, 3× your average) and its CTR fell 41% since Monday. Want me to pause it? It needs your approval.
          </div>
          <div className="agent-tools">
            <span className="tool-pill">metrics.query</span>
            <span className="tool-pill">campaigns.list</span>
            <span className="tool-pill">campaigns.pause · needs approval</span>
          </div>
        </div>
        <div>
          <span className="eyebrow">AI agents</span>
          <h2 className="mk-h2 left">Bring your own AI. Keep the keys.</h2>
          <p className="mk-sub left">
            Orbitry is an MCP server. Connect Claude, Cursor or any MCP client with an API key that only sees what you allow. Anything that spends money waits for a person.
          </p>
          <div className="row" style={{ gap: 10, marginTop: 18 }}>
            <span className="brand-chip"><BrandLogo id="claude" size={18} /> Claude</span>
            <span className="brand-chip"><span className="brand-glyph" style={{ WebkitMaskImage: 'url(/logos/cursor.svg)', maskImage: 'url(/logos/cursor.svg)', width: 16, height: 16 }} /> Cursor</span>
            <span className="brand-chip"><ShieldCheck size={15} /> Guardrails and approvals</span>
          </div>
        </div>
      </section>

      <section className="mk-section open-source card">
        <GitBranch size={22} />
        <div className="grow">
          <h3 style={{ margin: 0 }}>Open source, and yours to host</h3>
          <p className="muted" style={{ margin: '4px 0 0' }}>Run Orbitry on your own server for free, or let us run it for you at app.orbitry.co. Same product either way.</p>
        </div>
        <a href="https://github.com/badirj/orbitry" target="_blank" rel="noreferrer" className="button">View on GitHub</a>
      </section>

      <section className="mk-section faq">
        <h2 className="mk-h2">Questions</h2>
        {FAQ.map(([q, a]) => (
          <details key={q} className="faq-item">
            <summary>{q}</summary>
            <p className="muted">{a}</p>
          </details>
        ))}
      </section>

      <section className="final-cta">
        <h2>Your apps, in orbit.</h2>
        <p className="muted">Connect a store in two minutes and see your first numbers today.</p>
        <Link href="/login?mode=signup" className="button primary hero-btn">
          Start free <ArrowRight size={15} />
        </Link>
      </section>
    </MarketingLayout>
  );
}

function HeroShot() {
  const kpis = [
    { label: 'Revenue', value: 12480, f: (n: number) => `$${Math.round(n).toLocaleString('en-US')}`, delta: '+18%', data: [4, 5, 5, 7, 6, 8, 9, 8, 10, 12, 11, 13], color: '#a78bfa' },
    { label: 'Installs', value: 8214, f: (n: number) => Math.round(n).toLocaleString('en-US'), delta: '+9%', data: [6, 7, 6, 8, 9, 9, 10, 11, 10, 12, 12, 13], color: '#22d3ee' },
    { label: 'ROAS', value: 1.92, f: (n: number) => `${n.toFixed(2)}×`, delta: '+0.3', data: [3, 4, 3, 5, 5, 6, 5, 7, 7, 8, 9, 9], color: '#34d399' },
  ];
  return (
    <motion.div className="hero-shot" initial={{ opacity: 0, y: 40, rotateX: 12 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={{ delay: 0.35, duration: 0.9, ease: [0.22, 1, 0.36, 1] }}>
      <div className="shot-bar">
        <span /> <span /> <span />
        <em>app.orbitry.co</em>
      </div>
      <div className="shot-body">
        <div className="shot-kpis">
          {kpis.map((k, i) => (
            <div key={k.label} className="shot-kpi">
              <span className="muted">{k.label}</span>
              <b>
                <CountUp value={k.value} format={k.f} duration={1.4} />
              </b>
              <span className="shot-delta">{k.delta}</span>
              <Sparkline data={k.data} color={k.color} id={`hero-${i}`} />
            </div>
          ))}
        </div>
        <div className="shot-moves">
          <div className="row" style={{ gap: 8, fontWeight: 600, fontSize: 13 }}>
            Market moves <span className="live-dot" />
          </div>
          {DEMO_MOVES.slice(0, 4).map((m, i) => (
            <motion.div key={m.text} className="shot-move" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.9 + i * 0.12 }}>
              <span className="shot-move-icon" style={{ background: `${m.color}22`, color: m.color }}>
                <m.icon size={13} />
              </span>
              <span className="ellipsis">{m.text}</span>
              <span className="muted shot-when">{m.when}</span>
            </motion.div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}

function MovesTicker() {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setOffset((o) => (o + 1) % DEMO_MOVES.length), 2600);
    return () => clearInterval(t);
  }, []);
  const shown = Array.from({ length: 4 }, (_, i) => DEMO_MOVES[(offset + i) % DEMO_MOVES.length]!);
  return (
    <div className="card ticker" aria-label="Example market moves">
      <AnimatePresence initial={false} mode="popLayout">
        {shown.map((m) => (
          <motion.div
            key={m.text}
            layout
            className="shot-move big"
            initial={{ opacity: 0, y: -24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 260, damping: 28 }}
          >
            <span className="shot-move-icon" style={{ background: `${m.color}22`, color: m.color }}>
              <m.icon size={15} />
            </span>
            <span className="ellipsis">{m.text}</span>
            <span className="muted shot-when">{m.when}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
