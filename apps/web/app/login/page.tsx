'use client';

import { OrbitryLogo, OrbitryMark } from '@/components/Brand';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { BrandLogo } from '@/components/Logo';
import { api } from '@/lib/api';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  // From a paid plan on the pricing page: remembered so the plan page opens right after onboarding.
  const [plan, setPlan] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  const [opts, setOpts] = useState<{ google: boolean; signup: boolean; cloud: boolean } | null>(null);
  useEffect(() => {
    api<{ demoLogin: boolean; google: boolean; signup: boolean; cloud: boolean }>('/auth/options')
      .then((o) => {
        setDemo(o.demoLogin);
        setOpts(o);
      })
      .catch(() => {});
    // Back from Google with a problem, or sent here to create an account.
    const q = new URLSearchParams(window.location.search);
    if (q.get('error')) setError(q.get('error') === 'google_off' ? 'Google sign-in is not set up on this server.' : q.get('error'));
    if (q.get('mode') === 'signup') setMode('signup');
    const wanted = q.get('plan');
    if (wanted && /^[a-z]+$/.test(wanted)) setPlan(wanted);
  }, []);
  useEffect(() => {
    document.title = `${mode === 'login' ? 'Sign in' : 'Create your workspace'} · Orbitry`;
  }, [mode]);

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
      const created = mode === 'signup';
      await api(mode === 'login' ? '/auth/login' : '/auth/signup', {
        method: 'POST',
        body:
          mode === 'login'
            ? { email: form.email, password: form.password }
            : { email: form.email, password: form.password, workspaceName: form.workspaceName || undefined },
      });
      if (created && plan) sessionStorage.setItem('orbitry:plan', plan);
      window.location.href = created ? '/welcome' : '/';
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
          {opts?.google && (
            <>
              <motion.a href="/api/auth/google" className="google-btn" whileHover={{ y: -1 }} whileTap={{ scale: 0.98 }}>
                <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden>
                  <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                  <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                  <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                  <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
                </svg>
                Continue with Google
              </motion.a>
              <div className="or-divider">
                <span>or with email</span>
              </div>
            </>
          )}
          <form className="stack" onSubmit={submit} style={{ maxWidth: 'none' }}>
            <label>
              Email
              <input name="email" type="email" required autoComplete="email" placeholder="you@studio.com" />
            </label>
            <label>
              <span className="row" style={{ justifyContent: 'space-between' }}>
                Password
                {mode === 'login' && <a href="/forgot-password" className="muted" style={{ fontSize: 12, fontWeight: 450 }}>Forgot your password?</a>}
              </span>
              <input name="password" type="password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="At least 8 characters" />
            </label>
            <AnimatePresence initial={false}>
              {mode === 'signup' && (
                <motion.label initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                  Workspace name
                  <input name="workspaceName" placeholder="My studio" />
                  {plan && <span className="muted" style={{ fontSize: 12.5, fontWeight: 450 }}>You picked {plan[0]!.toUpperCase() + plan.slice(1)}. Everyone starts on Free; the plan page opens once your first app is set up.</span>}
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
            {mode === 'login' ? (opts?.signup ? 'New to Orbitry? ' : 'First time on this instance? ') : 'Already have an account? '}
            <a href="#" onClick={(e) => (e.preventDefault(), setError(null), setMode(mode === 'login' ? 'signup' : 'login'))}>
              {mode === 'login' ? (opts?.signup ? 'Create an account' : 'Create the first account') : 'Sign in'}
            </a>
          </p>
          {opts?.cloud && mode === 'signup' && (
            <p className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>
              By creating an account you agree to the <a href="/terms">Terms</a> and the <a href="/privacy">Privacy Policy</a>.
            </p>
          )}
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
