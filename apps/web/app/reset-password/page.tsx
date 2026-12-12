'use client';

import { useEffect, useState } from 'react';
import { AuthCard } from '@/components/AuthCard';
import { api } from '@/lib/api';

export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('token');
    setToken(t);
    // Keep the token out of the address bar and the history once it is read.
    if (t) window.history.replaceState(null, '', '/reset-password');
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get('password') ?? '');
    if (password !== String(fd.get('again') ?? '')) return setError('The two passwords are different');
    setBusy(true);
    setError(null);
    try {
      await api('/auth/reset', { method: 'POST', body: { token, password } });
      window.location.href = '/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Choose a new password" lead="You will be signed in, and signed out everywhere else.">
      {token === null ? (
        <p className="muted">
          This page needs the link from the reset email. <a href="/forgot-password">Ask for a new link</a>.
        </p>
      ) : (
        <form className="stack" onSubmit={submit} style={{ maxWidth: 'none' }}>
          <label>
            New password
            <input name="password" type="password" required minLength={8} autoComplete="new-password" autoFocus placeholder="At least 8 characters" />
          </label>
          <label>
            Once more
            <input name="again" type="password" required minLength={8} autoComplete="new-password" />
          </label>
          {error && (
            <p className="error" style={{ margin: 0 }}>
              {error} {/expired/.test(error) && <a href="/forgot-password">Ask for a new link</a>}
            </p>
          )}
          <button className="primary" disabled={busy} style={{ padding: '10px 14px' }}>
            {busy ? 'Saving' : 'Save and sign in'}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
