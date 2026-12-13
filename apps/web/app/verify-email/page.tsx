'use client';

import { CheckCircle2, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AuthCard } from '@/components/AuthCard';
import { api } from '@/lib/api';

export default function VerifyEmailPage() {
  const [state, setState] = useState<{ kind: 'busy' } | { kind: 'ok'; email: string } | { kind: 'err'; message: string }>({ kind: 'busy' });
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    window.history.replaceState(null, '', '/verify-email');
    if (!token) return setState({ kind: 'err', message: 'This page needs the link from the email we sent.' });
    api<{ email: string }>('/auth/verify', { method: 'POST', body: { token } })
      .then((r) => setState({ kind: 'ok', email: r.email }))
      .catch((e) => setState({ kind: 'err', message: (e as Error).message }));
  }, []);

  if (state.kind === 'ok')
    return (
      <AuthCard title="Email confirmed" lead={`Thanks. Password resets, invites and alerts will go to ${state.email}.`}>
        <div className="notice-ok" style={{ marginBottom: 18 }}>
          <CheckCircle2 size={18} /> <span>All set. You can close this tab or go back to your dashboard.</span>
        </div>
        <a className="button primary" href="/" style={{ width: '100%', justifyContent: 'center', padding: '10px 14px' }}>
          Open the dashboard
        </a>
      </AuthCard>
    );
  return (
    <AuthCard title="Confirming your email" lead="One moment.">
      {state.kind === 'busy' ? (
        <p className="muted row" style={{ gap: 8 }}>
          <Loader2 size={15} className="spin" /> Checking the link
        </p>
      ) : (
        <>
          <p className="error" style={{ marginTop: 0 }}>{state.message}</p>
          <a className="button" href="/">Go to the dashboard</a>
        </>
      )}
    </AuthCard>
  );
}
