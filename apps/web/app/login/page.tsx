'use client';

import { OrbitryLogo, OrbitryMark } from '@/components/Brand';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { BrandLogo } from '@/components/Logo';
import { api } from '@/lib/api';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    api<{ demoLogin: boolean }>('/auth/options').then((o) => setDemo(o.demoLogin)).catch(() => {});
  }, []);

  async function demoLogin() {
    setBusy(true);
    setError(null);
    try {
      await api('/auth/demo', { method: 'POST' });
      window.location.href = '/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(null);
    try {
      await api(mode === 'login' ? '/auth/login' : '/auth/signup', {
        method: 'POST',
        body:
          mode === 'login'
            ? { email: form.email, password: form.password }
            : { email: form.email, password: form.password, workspaceName: form.workspaceName || undefined },
      });
      window.location.href = '/';
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth2">
      <div className="auth2-form">
        <motion.div className="inner" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
          <div style={{ marginBottom: 40 }}>
            <OrbitryLogo size={30} />
          </div>
          <h1 style={{ fontSize: 28, margin: 0 }}>{mode === 'login' ? 'Welcome back' : 'Create your workspace'}</h1>
          <p className="muted" style={{ margin: '6px 0 26px' }}>
            {mode === 'login' ? 'Sign in to grow your apps.' : 'Ads, stores, revenue, content and AI agents in one place.'}
          </p>
          <form className="stack" onSubmit={submit} style={{ maxWidth: 'none' }}>
            <label>
              Email
              <input name="email" type="email" required autoComplete="email" placeholder="you@studio.com" />
            </label>
            <label>
              Password
              <input name="password" type="password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="At least 8 characters" />
            </label>
            <AnimatePresence initial={false}>
              {mode === 'signup' && (
                <motion.label initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                  Workspace name
                  <input name="workspaceName" placeholder="My studio" />
                </motion.label>
              )}
            </AnimatePresence>
            <AnimatePresence>
              {error && (
                <motion.p className="error" style={{ margin: 0 }} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: [0, -6, 6, -3, 0] }} exit={{ opacity: 0 }}>
                  {error}
                </motion.p>
              )}
            </AnimatePresence>
            <button className="primary" disabled={busy} style={{ padding: '10px 14px' }}>
              {busy ? '…' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>
          <AnimatePresence>
            {demo && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} style={{ overflow: 'hidden' }}>
                <div className="or-divider">
                  <span>or</span>
                </div>
                <motion.button type="button" className="demo-btn" disabled={busy} onClick={demoLogin} whileHover={{ y: -1 }} whileTap={{ scale: 0.98 }}>
                  <Play size={13} /> Try the demo account
                </motion.button>
                <p className="muted" style={{ fontSize: 11.5, margin: '8px 0 0', textAlign: 'center' }}>Development only. Turned off in production.</p>
              </motion.div>
            )}
          </AnimatePresence>
          <p className="muted" style={{ marginTop: 26, fontSize: 13 }}>
            {mode === 'login' ? 'First time on this instance? ' : 'Already have an account? '}
            <a href="#" onClick={(e) => (e.preventDefault(), setMode(mode === 'login' ? 'signup' : 'login'))}>
              {mode === 'login' ? 'Create the first account' : 'Sign in'}
            </a>
          </p>
        </motion.div>
      </div>
      <div className="auth2-side" aria-hidden>
        <Orbit />
        <p className="auth2-quote">Your stores, ad networks, revenue and socials, in orbit around one dashboard and any AI agent.</p>
      </div>
    </div>
  );
}

const RINGS: { r: number; ids: string[]; speed: number }[] = [
  { r: 110, ids: ['app-store-connect', 'google-play', 'revenuecat'], speed: 40 },
  { r: 200, ids: ['meta-ads', 'google-ads', 'tiktok-ads', 'apple-ads', 'youtube', 'instagram', 'claude', 'ga4'], speed: 70 },
];

function Orbit() {
  return (
    <div className="orbit">
      {RINGS.map((ring, k) => (
        <div key={k}>
          <span className="orbit-ring" style={{ left: 220 - ring.r, top: 220 - ring.r, width: ring.r * 2, height: ring.r * 2 }} />
          <motion.div
            style={{ position: 'absolute', inset: 0 }}
            animate={{ rotate: k % 2 ? -360 : 360 }}
            transition={{ duration: ring.speed, repeat: Infinity, ease: 'linear' }}
          >
            {ring.ids.map((id, i) => {
              const a = (i / ring.ids.length) * Math.PI * 2;
              return (
                <motion.span
                  key={id}
                  className="orbit-item"
                  style={{ x: Math.round(Math.cos(a) * ring.r - 20), y: Math.round(Math.sin(a) * ring.r - 20) }}
                  animate={{ rotate: k % 2 ? 360 : -360 }}
                  transition={{ duration: ring.speed, repeat: Infinity, ease: 'linear' }}
                >
                  <BrandLogo id={id} size={40} />
                </motion.span>
              );
            })}
          </motion.div>
        </div>
      ))}
      <motion.span className="orbit-core" animate={{ scale: [1, 1.05, 1] }} transition={{ duration: 4, repeat: Infinity }}>
        <OrbitryMark size={92} />
      </motion.span>
    </div>
  );
}
