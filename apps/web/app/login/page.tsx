'use client';

import { useState } from 'react';
import { api } from '@/lib/api';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    <main style={{ maxWidth: 420 }}>
      <h1>◎ Orbitry</h1>
      <p className="muted">The open-source growth OS for mobile apps.</p>
      <div className="card" style={{ marginTop: 24 }}>
        <form className="stack" onSubmit={submit}>
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Password
            <input name="password" type="password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          </label>
          {mode === 'signup' && (
            <label>
              Workspace name
              <input name="workspaceName" placeholder="My studio" />
            </label>
          )}
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={busy}>
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </div>
      <p className="muted" style={{ marginTop: 16 }}>
        {mode === 'login' ? 'First time on this instance? ' : 'Already have an account? '}
        <a href="#" onClick={(e) => (e.preventDefault(), setMode(mode === 'login' ? 'signup' : 'login'))}>
          {mode === 'login' ? 'Create the first account' : 'Sign in'}
        </a>
      </p>
    </main>
  );
}
