'use client';

import { UpgradeDialog } from '@/components/Plan';
import { OrbitryLogo } from '@/components/Brand';
import { ArrowLeft, ArrowRight, Bot, Check, Loader2, Sparkles, Star } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AppIcon, BrandLogo } from '@/components/Logo';
import { api } from '@/lib/api';
import { StoreSearch, type Hit } from '@/components/StoreSearch';
import { appsChanged } from '@/lib/current-app';

interface Connector { id: string; name: string; category: string; scope: 'app' | 'workspace' }
interface Created { id: string; name: string; iconUrl: string | null }

const STEPS = ['Your app', 'Data sources', 'AI agent'];
const PICKS = ['app-store-connect', 'google-play', 'revenuecat', 'meta-ads', 'google-ads', 'tiktok-ads', 'apple-ads', 'appsflyer', 'adjust', 'ga4', 'posthog', 'amplitude'];
const compact = (n: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** First run: find the app in the store, connect sources, connect an agent. */
export default function Welcome() {
  const [step, setStep] = useState(0);
  const [app, setApp] = useState<Created | null>(null);
  const [platform, setPlatform] = useState<Platform>('ios');
  const [first, setFirst] = useState(true);

  useEffect(() => {
    api<{ data: unknown[] }>('/apps').then((r) => setFirst(r.data.length === 0)).catch(() => {});
  }, []);

  return (
    <div className="onboard">
      <UpgradeDialog />
      <div className="onboard-top">
        <Link href="/" aria-label="Orbitry home">
          <OrbitryLogo size={28} />
        </Link>
        <div className="steps">
          {STEPS.map((s, i) => (
            <div key={s} className={`step ${i === step ? 'on' : i < step ? 'done' : ''}`}>
              <span className="step-dot">{i < step ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
              <span className="step-label">{s}</span>
              {i < STEPS.length - 1 && <span className="step-line" />}
            </div>
          ))}
        </div>
        {!first ? (
          <Link href="/" className="muted" style={{ fontSize: 13 }}>
            Skip
          </Link>
        ) : (
          <span />
        )}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          className="onboard-body"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        >
          {step === 0 && (
            <FindApp
              first={first}
              onCreated={(a, p) => {
                setApp(a);
                setPlatform(p);
                localStorage.setItem('orbitry:app', a.id);
                appsChanged();
                setStep(1);
              }}
            />
          )}
          {step === 1 && app && <Sources app={app} platform={platform} onNext={() => setStep(2)} />}
          {step === 2 && app && <Agent app={app} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

type Platform = 'ios' | 'android' | 'both';
const PLATFORMS: { id: Platform; title: string; body: string; logos: string[] }[] = [
  { id: 'ios', title: 'App Store', body: 'iPhone and iPad', logos: ['app-store-connect'] },
  { id: 'android', title: 'Google Play', body: 'Android phones and tablets', logos: ['google-play'] },
  { id: 'both', title: 'Both stores', body: 'One app, two platforms', logos: ['app-store-connect', 'google-play'] },
];

function FindApp({ first, onCreated }: { first: boolean; onCreated: (a: Created, platform: Platform) => void }) {
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [ios, setIos] = useState<Hit | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(false);

  async function create(body: Record<string, unknown>, key: string, p: Platform) {
    setBusy(key);
    setError(null);
    try {
      onCreated(await api<Created>('/apps', { method: 'POST', body }), p);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }
  const iosBody = (h: Hit) => ({ name: h.name, iconUrl: h.iconUrl, iosAppStoreId: h.key });

  async function demo() {
    setBusy('demo');
    try {
      const app = await api<Created>('/apps', { method: 'POST', body: { name: 'Demo app' } });
      const con = await api<{ id: string }>('/connections', { method: 'POST', body: { provider: 'sandbox', appId: app.id, name: 'Sandbox', credentials: {}, config: { seed: 'demo' } } });
      await api(`/connections/${con.id}/sync`, { method: 'POST' });
      localStorage.setItem('orbitry:app', app.id);
      window.location.href = '/';
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  const back = (
    <button className="ghost back-link" onClick={() => (setIos(null), setPlatform(null), setBusy(null))}>
      <ArrowLeft size={14} /> Change store
    </button>
  );

  return (
    <>
      <h1 className="onboard-title">
        {first ? (
          <>
            Welcome. <span className="gradient-text">Which app are we growing?</span>
          </>
        ) : (
          'Add an app'
        )}
      </h1>

      {!platform && (
        <>
          <p className="muted onboard-sub">First, where do people download it? We look it up in the store and fill in the name, icon and store ids, so ratings, keyword ranks and competitors work before you connect anything.</p>
          <div className="platform-grid">
            {PLATFORMS.map((p, i) => (
              <motion.button
                key={p.id}
                className="platform-card"
                onClick={() => setPlatform(p.id)}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0, transition: { delay: i * 0.05 } }}
                whileHover={{ y: -3 }}
              >
                <span className="platform-logos">
                  {p.logos.map((l) => <BrandLogo key={l} id={l} size={44} />)}
                </span>
                <b>{p.title}</b>
                <span className="muted">{p.body}</span>
              </motion.button>
            ))}
          </div>
        </>
      )}

      {platform === 'ios' && (
        <>
          <p className="muted onboard-sub">Search by the name people see in the store.</p>
          <StoreSearch store="ios" picking={busy} onPick={(h) => create(iosBody(h), h.key, 'ios')} />
          {back}
        </>
      )}

      {platform === 'android' && (
        <>
          <p className="muted onboard-sub">Search by name, or paste the package name or the Play Store link for an exact match.</p>
          <StoreSearch store="android" picking={busy} onPick={(h) => create({ name: h.name, iconUrl: h.iconUrl, androidPackage: h.key }, h.key, 'android')} />
          {back}
        </>
      )}

      {platform === 'both' && (
        <>
          <div className="pick-steps">
            <span className={`pick-step ${ios ? 'done' : 'on'}`}>
              <BrandLogo id="app-store-connect" size={22} /> {ios ? ios.name : 'App Store'} {ios && <Check size={14} />}
            </span>
            <span className="step-line" />
            <span className={`pick-step ${ios ? 'on' : ''}`}>
              <BrandLogo id="google-play" size={22} /> Google Play
            </span>
          </div>
          {!ios ? (
            <>
              <p className="muted onboard-sub">Start with the App Store version.</p>
              <StoreSearch store="ios" picking={busy} onPick={setIos} />
            </>
          ) : (
            <>
              <p className="muted onboard-sub">Now the same app on Google Play. We searched for “{ios.name}”; paste the package name if it is not listed.</p>
              <StoreSearch
                key="play"
                store="android"
                initial={ios.name}
                picking={busy}
                onPick={(h) => create({ ...iosBody(ios), androidPackage: h.key }, h.key, 'both')}
              />
              <button className="ghost back-link" onClick={() => create(iosBody(ios), 'ios-only', 'ios')} disabled={!!busy}>
                Not on Google Play yet: add the iOS app only
              </button>
            </>
          )}
          {back}
        </>
      )}

      {error && <p className="error">{error}</p>}

      <div className="onboard-alt">
        <button className="ghost" onClick={() => setManual((m) => !m)}>
          Not published yet? Add it by hand
        </button>
        <span className="sep" />
        <button className="ghost" onClick={demo} disabled={!!busy}>
          <Sparkles size={14} /> {busy === 'demo' ? 'Loading 60 days of demo data…' : 'Just exploring: use demo data'}
        </button>
      </div>

      <AnimatePresence>
        {manual && (
          <motion.form
            className="card stack"
            style={{ marginTop: 12 }}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={(e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
              const p: Platform = f.iosBundleId && f.androidPackage ? 'both' : f.androidPackage ? 'android' : 'ios';
              create({ name: f.name, iosBundleId: f.iosBundleId || null, androidPackage: f.androidPackage || null }, 'manual', p);
            }}
          >
            <label>
              App name
              <input name="name" required placeholder="My app" />
            </label>
            <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <label className="grow">
                iOS bundle id
                <input name="iosBundleId" placeholder="com.example.app" />
              </label>
              <label className="grow">
                Android package
                <input name="androidPackage" placeholder="com.example.app" />
              </label>
            </div>
            <button className="primary" disabled={busy === 'manual'}>
              Add app
            </button>
          </motion.form>
        )}
      </AnimatePresence>
    </>
  );
}

function Sources({ app, platform, onNext }: { app: Created; platform: Platform; onNext: () => void }) {
  const [connectors, setConnectors] = useState<Connector[]>([]);
  useEffect(() => {
    api<{ data: Connector[] }>('/connectors').then((r) => setConnectors(r.data.filter((c) => c.scope === 'app' && c.id !== 'sandbox')));
  }, []);
  const recommended: [string, string][] = [
    ...(platform !== 'android' ? ([['app-store-connect', 'Downloads and reviews for the iOS app']] as [string, string][]) : []),
    ...(platform !== 'ios' ? ([['google-play', 'Installs, uninstalls and reviews for the Android app']] as [string, string][]) : []),
    ['revenuecat', 'Subscription revenue, trials, renewals, refunds and MRR'],
  ];
  const recIds = new Set(recommended.map(([id]) => id));
  const ordered = [...connectors].filter((c) => !recIds.has(c.id) && (platform !== 'ios' || c.id !== 'google-play') && (platform !== 'android' || !['app-store-connect', 'apple-ads'].includes(c.id))).sort((a, b) => (PICKS.indexOf(a.id) + 1 || 99) - (PICKS.indexOf(b.id) + 1 || 99));
  const groups: [string, string][] = [
    ['stores', 'Stores'],
    ['revenue', 'Revenue'],
    ['ads', 'Ad networks'],
    ['attribution', 'Attribution'],
    ['analytics', 'Analytics'],
    ['publishing', 'Social'],
    ['other', 'Anything else'],
  ];

  return (
    <>
      <div className="row" style={{ gap: 14, justifyContent: 'center' }}>
        <AppIcon src={app.iconUrl} name={app.name} size={56} />
      </div>
      <h1 className="onboard-title">Where does {app.name}’s data live?</h1>
      <p className="muted onboard-sub">Connect what you use. Every source is read-only until you allow changes, and keys are encrypted at rest. You can do this later from the app page.</p>
      <div style={{ marginTop: 22 }}>
        <div className="nav-section" style={{ padding: '0 0 8px' }}>Recommended for {app.name}</div>
        <div className="rec-grid">
          {recommended.map(([id, why], i) => {
            const c = connectors.find((x) => x.id === id);
            if (!c) return null;
            return (
              <motion.a key={id} href={`/apps/${app.id}?connect=${id}`} className="rec-tile" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.05 } }} whileHover={{ y: -2 }}>
                <BrandLogo id={id} size={40} />
                <div style={{ minWidth: 0 }}>
                  <b>{c.name}</b>
                  <div className="muted" style={{ fontSize: 12.5 }}>{why}</div>
                </div>
                <ArrowRight size={15} className="rec-arrow" />
              </motion.a>
            );
          })}
        </div>
      </div>
      {groups.map(([cat, label]) => {
        const items = ordered.filter((c) => c.category === cat);
        if (!items.length) return null;
        return (
          <div key={cat} style={{ marginTop: 18 }}>
            <div className="nav-section" style={{ padding: '0 0 8px' }}>{label}</div>
            <div className="logo-grid">
              {items.map((c, i) => (
                <motion.a
                  key={c.id}
                  href={`/apps/${app.id}?connect=${c.id}`}
                  className="logo-tile"
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1, transition: { delay: i * 0.03 } }}
                  whileHover={{ y: -2 }}
                >
                  <BrandLogo id={c.id} size={34} />
                  <span>{c.name}</span>
                </motion.a>
              ))}
            </div>
          </div>
        );
      })}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 28, gap: 10 }}>
        <button className="primary" onClick={onNext}>
          Continue <ArrowRight size={14} />
        </button>
      </div>
    </>
  );
}

function Agent({ app }: { app: Created }) {
  const [wantedPlan, setWantedPlan] = useState<string | null>(null);
  useEffect(() => setWantedPlan(sessionStorage.getItem('orbitry:plan')), []);
  return (
    <>
      <div className="row" style={{ justifyContent: 'center' }}>
        <span className="agent-hero">
          <Bot size={30} />
        </span>
      </div>
      <h1 className="onboard-title">Let your AI agent run growth</h1>
      <p className="muted onboard-sub">
        Orbitry is an MCP server. Claude, Cursor or any MCP client can read {app.name}’s metrics, draft posts, track competitors and propose budget changes. Changes wait for your approval.
      </p>
      <div className="agent-row">
        {(['claude', 'cursor'] as const).map((id) => (
          <div key={id} className="card row" style={{ gap: 12 }}>
            <BrandLogo id={id} size={38} />
            <div>
              <b>{id === 'claude' ? 'Claude' : 'Cursor'}</b>
              <div className="muted" style={{ fontSize: 12.5 }}>{id === 'claude' ? 'Desktop, Code and claude.ai' : 'Agent mode'}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 28, gap: 10 }}>
        <Link href="/agents" className="button">
          <Bot size={14} /> Connect an agent
        </Link>
        <Link href={wantedPlan ? '/settings/billing' : '/'} className="button primary" onClick={() => sessionStorage.removeItem('orbitry:plan')}>
          {wantedPlan ? 'Choose your plan' : 'Go to dashboard'} <ArrowRight size={14} />
        </Link>
      </div>
    </>
  );
}
