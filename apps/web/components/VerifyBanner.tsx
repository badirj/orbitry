'use client';

import { AnimatePresence, motion } from 'motion/react';
import { MailCheck, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';

/** Thin bar asking a new account to confirm its email. Shown only on the hosted service. */
export function VerifyBanner({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  async function resend() {
    setState('busy');
    setError(null);
    try {
      await api('/me/verify-email', { method: 'POST' });
      setState('sent');
    } catch (e) {
      setError((e as Error).message);
      setState('idle');
    }
  }
  return (
    <AnimatePresence>
      {!closed && (
        <motion.div className="verify-bar" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, marginBottom: 0 }}>
          <span className="verify-ico"><MailCheck size={15} /></span>
          <span className="grow">
            <b>Confirm your email.</b> We sent a link to {email}. Until then, password resets and invites cannot reach you.
            {error && <span className="error"> {error}</span>}
          </span>
          {state === 'sent' ? (
            <span className="verify-sent">Sent. Check your inbox.</span>
          ) : (
            <button className="ghost" onClick={resend} disabled={state === 'busy'}>
              {state === 'busy' ? 'Sending' : 'Send it again'}
            </button>
          )}
          <button className="ghost icon-btn" aria-label="Hide for now" onClick={() => setClosed(true)}>
            <X size={14} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
