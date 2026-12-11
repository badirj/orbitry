'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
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
    <div className="auth">
      <motion.div className="panel" initial={{ opacity: 0, y: 20, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
        <motion.div className="orb" animate={{ rotate: [0, 8, -6, 0], scale: [1, 1.04, 1] }} transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }} />
        <h1 style={{ fontSize: 30 }}>
          Grow your apps <span className="gradient-text">on autopilot</span>
        </h1>
        <p className="muted">Ads, stores, revenue, content and AI agents: the open-source growth OS for mobile apps.</p>
        <div className="card" style={{ marginTop: 24 }}>
          <form className="stack" onSubmit={submit} style={{ maxWidth: 'none' }}>
            <label>
              Email
              <input name="email" type="email" required autoComplete="email" />
            </label>
            <label>
              Password
              <input name="password" type="password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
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
            <button className="primary" disabled={busy}>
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
                  <span className="ai-spark-inline">▶</span> Try the demo account
                </motion.button>
                <p className="muted" style={{ fontSize: 11.5, margin: '8px 0 0', textAlign: 'center' }}>Development only. Turned off in production.</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <p className="muted" style={{ marginTop: 16 }}>
          {mode === 'login' ? 'First time on this instance? ' : 'Already have an account? '}
          <a href="#" onClick={(e) => (e.preventDefault(), setMode(mode === 'login' ? 'signup' : 'login'))}>
            {mode === 'login' ? 'Create the first account' : 'Sign in'}
          </a>
        </p>
      </motion.div>
    </div>
  );
}
