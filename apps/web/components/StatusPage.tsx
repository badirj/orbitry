'use client';

import { motion } from 'motion/react';
import Link from 'next/link';
import { OrbitryMark } from '@/components/Brand';

/** Full-page state for 404 and crashes: the mark drifting off its orbit, a line of copy, a way back. */
export function StatusPage({ code, title, body, action }: { code: string; title: string; body: string; action?: React.ReactNode }) {
  return (
    <main className="status-page">
      <div className="status-orbit" aria-hidden>
        <motion.div className="status-ring" animate={{ rotate: 360 }} transition={{ duration: 40, repeat: Infinity, ease: 'linear' }} />
        <motion.div animate={{ y: [0, -10, 0], rotate: [0, -6, 0] }} transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}>
          <OrbitryMark size={84} />
        </motion.div>
      </div>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
        <div className="status-code">{code}</div>
        <h1>{title}</h1>
        <p className="muted">{body}</p>
        <div className="row" style={{ justifyContent: 'center', gap: 10, marginTop: 22 }}>
          {action}
          <Link href="/" className="button primary">
            Back to Home
          </Link>
        </div>
      </motion.div>
    </main>
  );
}
