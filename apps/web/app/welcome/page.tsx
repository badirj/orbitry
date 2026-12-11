'use client';

import { OrbitryLogo } from '@/components/Brand';
import { ArrowRight, Bot, Check, Loader2, Search, Sparkles, Star } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AppIcon, BrandLogo } from '@/components/Logo';
import { api } from '@/lib/api';
import { appsChanged } from '@/lib/current-app';

interface StoreApp {
  iosAppStoreId: string;
  name: string;
  sellerName: string | null;
  iconUrl: string | null;
  category: string | null;
  rating: number | null;
  ratingCount: number | null;
}
interface Connector { id: string; name: string; category: string; scope: 'app' | 'workspace' }
interface Created { id: string; name: string; iconUrl: string | null }

const STEPS = ['Your app', 'Data sources', 'AI agent'];
const PICKS = ['app-store-connect', 'google-play', 'revenuecat', 'meta-ads', 'google-ads', 'tiktok-ads', 'apple-ads', 'appsflyer', 'adjust', 'ga4', 'posthog', 'amplitude'];
const compact = (n: number) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** First run: find the app in the store, connect sources, connect an agent. */
export default function Welcome() {
  const [step, setStep] = useState(0);
  const [app, setApp] = useState<Created | null>(null);
  const [first, setFirst] = useState(true);

  useEffect(() => {
    api<{ data: unknown[] }>('/apps').then((r) => setFirst(r.data.length === 0)).catch(() => {});
  }, []);

  return (
    <div className="onboard">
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
              onCreated={(a) => {
                setApp(a);
                localStorage.setItem('orbitry:app', a.id);
                appsChanged();
                setStep(1);
              }}
            />
          )}
          {step === 1 && app && <Sources app={app} onNext={() => setStep(2)} />}
          {step === 2 && app && <Agent app={app} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function FindApp({ first, onCreated }: { first: boolean; onCreated: (a: Created) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<StoreApp[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(false);

  // Search as you type, debounced.
  useEffect(() => {
    if (q.trim().length < 2) return setResults(null);
    const t = setTimeout(() => {
      setBusy('search');
      api<{ data: StoreApp[] }>(`/intel/lookup?q=${encodeURIComponent(q.trim())}`)
        .then((r) => (setResults(r.data), setError(null)))
        .catch((e) => setError(e.message))
        .finally(() => setBusy(null));
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  async function create(body: Record<string, unknown>, key: string) {
    setBusy(key);
    setError(null);
    try {
      onCreated(await api<Created>('/apps', { method: 'POST', body }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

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
      <p className="muted onboard-sub">Find it on the App Store and we fill in the name, icon and store id. Ratings, keyword ranks and competitors work right away, before you connect anything.</p>

      <div className="big-search">
        {busy === 'search' ? <Loader2 size={18} className="spin-icon" /> : <Search size={18} />}
        <input autoFocus placeholder="Search the App Store: your app's name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="store-results">
        <AnimatePresence initial={false}>
          {results?.map((a, i) => (
            <motion.button
              key={a.iosAppStoreId}
              className="store-result"
              disabled={!!busy && busy !== 'search'}
              onClick={() => create({ name: a.name, iconUrl: a.iconUrl, iosAppStoreId: a.iosAppStoreId }, a.iosAppStoreId)}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transition: { delay: i * 0.03 } }}
              exit={{ opacity: 0 }}
              layout
            >
              <AppIcon src={a.iconUrl} name={a.name} size={48} />
              <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                <div className="ellipsis" style={{ fontWeight: 600 }}>{a.name}</div>
                <div className="muted ellipsis" style={{ fontSize: 12.5 }}>
                  {[a.sellerName, a.category].filter(Boolean).join(' · ')}
                </div>
                {a.rating != null && (
                  <div style={{ fontSize: 12, color: 'var(--warn)' }}>
                    <Star size={11} className="ico" fill="currentColor" /> {a.rating} <span className="muted">({compact(a.ratingCount ?? 0)})</span>
                  </div>
                )}
              </div>
              <span className="pick">{busy === a.iosAppStoreId ? <Loader2 size={16} className="spin-icon" /> : <>This is mine <ArrowRight size={14} /></>}</span>
            </motion.button>
          ))}
        </AnimatePresence>
        {results && results.length === 0 && <p className="muted">No App Store results. Add it by hand below.</p>}
      </div>

      {error && <p className="error">{error}</p>}

      <div className="onboard-alt">
        <button className="ghost" onClick={() => setManual((m) => !m)}>
          Not on the App Store yet, or Android only?
        </button>
        <span className="muted">·</span>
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
              create({ name: f.name, iosBundleId: f.iosBundleId || null, androidPackage: f.androidPackage || null }, 'manual');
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

function Sources({ app, onNext }: { app: Created; onNext: () => void }) {
  const [connectors, setConnectors] = useState<Connector[]>([]);
  useEffect(() => {
    api<{ data: Connector[] }>('/connectors').then((r) => setConnectors(r.data.filter((c) => c.scope === 'app' && c.id !== 'sandbox')));
  }, []);
  const ordered = [...connectors].sort((a, b) => (PICKS.indexOf(a.id) + 1 || 99) - (PICKS.indexOf(b.id) + 1 || 99));
  const groups: [string, string][] = [
    ['stores', 'Stores'],
    ['revenue', 'Revenue'],
    ['ads', 'Ad networks'],
    ['attribution', 'Attribution'],
    ['analytics', 'Analytics'],
    ['publishing', 'Social'],
  ];

  return (
    <>
      <div className="row" style={{ gap: 14, justifyContent: 'center' }}>
        <AppIcon src={app.iconUrl} name={app.name} size={56} />
      </div>
      <h1 className="onboard-title">Where does {app.name}’s data live?</h1>
      <p className="muted onboard-sub">Connect what you use. Every source is read-only until you allow changes, and keys are encrypted at rest. You can do this later from the app page.</p>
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
        <Link href="/" className="button primary">
          Go to dashboard <ArrowRight size={14} />
        </Link>
      </div>
    </>
  );
}
