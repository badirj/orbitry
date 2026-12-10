'use client';

import { motion } from 'motion/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { CommandPalette, NAV } from './CommandPalette';
import { ToastProvider } from './Toast';

export interface Me {
  user: { email: string; name: string | null } | null;
  workspaces: { id: string; name: string; role: string }[] | null;
  workspaceId: string;
  canWrite: boolean;
}

// Kept between pages so navigation never flashes a skeleton.
let cachedMe: Me | null = null;
let cachedPending = 0;
let cachedInbox = 0;

export function Shell({ children }: { children: (me: Me) => React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(cachedMe);
  const [pending, setPending] = useState(cachedPending);
  const [inbox, setInbox] = useState(cachedInbox);
  const [palette, setPalette] = useState(false);
  const path = usePathname();

  useEffect(() => {
    api<Me>('/me').then((m) => setMe((cachedMe = m))).catch(() => {});
    api<{ data: unknown[] }>('/actions?status=pending').then((r) => setPending((cachedPending = r.data.length))).catch(() => {});
    api<{ open: number }>('/comments?limit=1').then((r) => setInbox((cachedInbox = r.open))).catch(() => {});
  }, [path]);
  // Pages announce handled items so the sidebar counts stay true without a reload.
  useEffect(() => {
    const onCounts = (e: Event) => {
      const d = (e as CustomEvent<{ inbox?: number; pending?: number }>).detail ?? {};
      if (d.inbox !== undefined) setInbox((cachedInbox = d.inbox));
      if (d.pending !== undefined) setPending((cachedPending = d.pending));
    };
    window.addEventListener('orbitry:counts', onCounts);
    return () => window.removeEventListener('orbitry:counts', onCounts);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  }

  const isActive = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  const workspace = me?.workspaces?.find((w) => w.id === me.workspaceId);
  let section = '';
  return (
    <ToastProvider>
      <div className="layout">
        <aside className="sidebar">
          <Link href="/" className="brand">
            <span className="brand-mark">◎</span> Orbitry
          </Link>
          {NAV.map((n) => {
            const head = n.section !== section ? <div className="nav-section">{n.section}</div> : null;
            section = n.section;
            const active = isActive(n.href);
            return (
              <div key={n.href}>
                {head}
                <Link href={n.href} className={`nav-link ${active ? 'active' : ''}`}>
                  {active && <motion.span layoutId="nav-pill" className="pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                  <span className="icon">{n.icon}</span>
                  {n.label}
                  {((n.href === '/approvals' && pending > 0) || (n.href === '/inbox' && inbox > 0)) && (
                    <motion.span key={n.href === '/inbox' ? inbox : pending} className="count" initial={{ scale: 0 }} animate={{ scale: 1 }}>
                      {n.href === '/inbox' ? inbox : pending}
                    </motion.span>
                  )}
                </Link>
              </div>
            );
          })}
          <div className="spacer" />
          {me && (
            <div className="me">
              <div style={{ color: 'var(--text)' }}>{workspace?.name}</div>
              <div>{me.user?.email}</div>
              <button className="ghost" style={{ padding: '4px 0', marginTop: 6 }} onClick={logout}>
                Sign out
              </button>
            </div>
          )}
        </aside>
        <div>
          <div className="topbar">
            <button className="search-trigger" onClick={() => setPalette(true)} aria-label="Open command palette">
              <span>⌕</span> Search or jump to… <kbd>Ctrl K</kbd>
            </button>
          </div>
          <main>
            <motion.div key={path} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
              {me ? children(me) : <Skeleton />}
            </motion.div>
          </main>
        </div>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </ToastProvider>
  );
}

function Skeleton() {
  return (
    <div className="grid" style={{ marginTop: 40 }}>
      {[0, 1, 2, 3].map((i) => (
        <motion.div key={i} className="card" style={{ height: 120 }} animate={{ opacity: [0.4, 0.8, 0.4] }} transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.1 }} />
      ))}
    </div>
  );
}
