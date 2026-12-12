'use client';

import { motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { OrbitryLogo } from './Brand';

/** Header and footer of the public pages (product, pricing, privacy, terms). */
export function MarketingLayout({ children }: { children: React.ReactNode }) {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    api('/me').then(() => setSignedIn(true)).catch(() => {});
  }, []);
  return (
    <div className="mk">
      <header className="mk-nav">
        <Link href="/site" aria-label="Orbitry">
          <OrbitryLogo size={26} />
        </Link>
        <nav>
          <Link href="/site#features">Product</Link>
          <Link href="/pricing">Pricing</Link>
          <a href="https://github.com/badirj/orbitry" target="_blank" rel="noreferrer">GitHub</a>
        </nav>
        <div className="mk-nav-cta">
          {signedIn ? (
            <Link href="/" className="button primary">Open dashboard</Link>
          ) : (
            <>
              <Link href="/login" className="mk-signin">Sign in</Link>
              <Link href="/login?mode=signup" className="button primary">Start free</Link>
            </>
          )}
        </div>
      </header>
      <motion.main initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}>
        {children}
      </motion.main>
      <footer className="mk-footer">
        <div>
          <OrbitryLogo size={22} />
          <p className="muted">The growth OS for mobile apps. Open source.</p>
        </div>
        <div className="mk-footer-links">
          <Link href="/pricing">Pricing</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <a href="https://github.com/badirj/orbitry" target="_blank" rel="noreferrer">GitHub</a>
          <a href="mailto:hello@orbitry.co">hello@orbitry.co</a>
        </div>
        <p className="muted mk-copy">© {new Date().getFullYear()} Orbitry</p>
      </footer>
    </div>
  );
}

/** Long-form text pages (privacy, terms). */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <MarketingLayout>
      <article className="legal">
        <h1>{title}</h1>
        <p className="muted">Last updated {updated}</p>
        {children}
      </article>
    </MarketingLayout>
  );
}
