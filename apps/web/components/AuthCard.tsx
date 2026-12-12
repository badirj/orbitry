'use client';

import { motion } from 'motion/react';
import { OrbitryLogo } from './Brand';

/** The narrow centred card used by the password pages. */
export function AuthCard({ title, lead, children }: { title: string; lead: string; children: React.ReactNode }) {
  return (
    <div className="auth-center">
      <motion.div className="auth-card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
        <a href="/login" aria-label="Orbitry" style={{ display: 'inline-block', marginBottom: 32 }}>
          <OrbitryLogo size={26} />
        </a>
        <h1 style={{ fontSize: 24, margin: 0 }}>{title}</h1>
        <p className="muted" style={{ margin: '6px 0 24px' }}>{lead}</p>
        {children}
      </motion.div>
    </div>
  );
}
