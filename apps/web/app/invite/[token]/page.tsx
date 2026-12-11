'use client';

import { OrbitryLogo } from '@/components/Brand';
import { use, useState } from 'react';
import { api } from '@/lib/api';

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await api('/auth/accept-invite', {
        method: 'POST',
        body: { token, password: fd.get('password'), name: fd.get('name') || undefined },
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
      <div style={{ margin: '48px 0 20px' }}><OrbitryLogo size={30} /></div>
      <h1>Join your team on Orbitry</h1>
      <p className="muted">Choose a password. If you already have an account on this instance, enter its password.</p>
      <form className="stack card" style={{ marginTop: 16 }} onSubmit={submit}>
        <label>
          Name
          <input name="name" autoComplete="name" />
        </label>
        <label>
          Password
          <input name="password" type="password" required minLength={8} autoComplete="new-password" />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>Join workspace</button>
      </form>
    </main>
  );
}
