'use client';

import { AnimatePresence, motion } from 'motion/react';
import { MailCheck } from 'lucide-react';
import { useState } from 'react';
import { AuthCard } from '@/components/AuthCard';
import { api } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email') ?? '');
    setBusy(true);
    setError(null);
    try {
      await api('/auth/forgot', { method: 'POST', body: { email } });
      setSent(email);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Reset your password" lead="We will email you a link to choose a new one.">
      <AnimatePresence mode="wait">
        {sent ? (
          <motion.div key="sent" className="notice-ok" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}>
            <MailCheck size={18} />
            <div>
              <b>Check your inbox</b>
              <p className="muted" style={{ margin: '4px 0 0' }}>
                If {sent} has an Orbitry account, a reset link is on its way. It works once, for an hour.
              </p>
            </div>
          </motion.div>
        ) : (
          <motion.form key="form" className="stack" onSubmit={submit} style={{ maxWidth: 'none' }} exit={{ opacity: 0 }}>
            <label>
              Email
              <input name="email" type="email" required autoComplete="email" autoFocus placeholder="you@studio.com" />
            </label>
            {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
            <button className="primary" disabled={busy} style={{ padding: '10px 14px' }}>
              {busy ? 'Sending' : 'Email me a link'}
            </button>
          </motion.form>
        )}
      </AnimatePresence>
      <p className="muted" style={{ marginTop: 22, fontSize: 13 }}>
        Remembered it? <a href="/login">Sign in</a>
      </p>
    </AuthCard>
  );
}
