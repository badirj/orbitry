'use client';

import { OrbitryLogo, OrbitryMark } from './Brand';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { appsChanged, useApps, useCurrentApp } from '@/lib/current-app';
import { AppBackdrop } from './AppBackdrop';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { LogOut, Menu, Search } from 'lucide-react';
import { AppSwitcher } from './AppSwitcher';
import { CommandPalette, NAV } from './CommandPalette';
import { ToastProvider } from './Toast';
import { SideExtras, UpgradeDialog } from './Plan';
import { VerifyBanner } from './VerifyBanner';
import { useBilling } from '@/lib/billing';

export interface Me {
  user: { email: string; name: string | null; emailVerified?: boolean } | null;
  workspaces: { id: string; name: string; role: string }[] | null;
  workspaceId: string;
  canWrite: boolean;
}

// Kept between pages so navigation never flashes a skeleton.
let cachedMe: Me | null = null;
let cachedPending = 0;
let cachedInbox = 0;
let cachedInsights = 0;

export function Shell({ children }: { children: (me: Me) => React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(cachedMe);
  const [pending, setPending] = useState(cachedPending);
  const [inbox, setInbox] = useState(cachedInbox);
  const [insights, setInsights] = useState(cachedInsights);
  const [palette, setPalette] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const apps = useApps();
  const { app: currentApp } = useCurrentApp(apps);
  const cloud = useBilling()?.cloud ?? false;
  // No apps yet: start with onboarding, except on setup pages.
  const needsOnboarding = !!me?.canWrite && apps?.length === 0 && !/^\/(settings|agents|connectors|approvals)/.test(path);
  useEffect(() => {
    if (!needsOnboarding) return;
    // The cached list can predate an app just added on /welcome: confirm before redirecting.
    let live = true;
    api<{ data: unknown[] }>('/apps')
      .then((r) => {
        if (!live) return;
        if (r.data.length === 0) router.replace('/welcome');
        else appsChanged();
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [needsOnboarding]);
  useEffect(() => setDrawer(false), [path]);

  useEffect(() => {
    api<Me>('/me').then((m) => setMe((cachedMe = m))).catch(() => {});
    api<{ data: unknown[] }>('/actions?status=pending').then((r) => setPending((cachedPending = r.data.length))).catch(() => {});
    api<{ open: number }>('/comments?limit=1').then((r) => setInbox((cachedInbox = r.open))).catch(() => {});
    api<{ unread: number }>('/insights?limit=1').then((r) => setInsights((cachedInsights = r.unread))).catch(() => {});
  }, [path]);
  // Pages announce handled items so the sidebar counts stay true without a reload.
  useEffect(() => {
    const onCounts = (e: Event) => {
      const d = (e as CustomEvent<{ inbox?: number; pending?: number; insights?: number }>).detail ?? {};
      if (d.insights !== undefined) setInsights((cachedInsights = d.insights));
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
  // The deepest nav entry that matches, for the small section label above each page title.
  const page = [...NAV].sort((a, b) => b.href.length - a.href.length).find((n) => isActive(n.href));
  const nav = (pill: string) => {
    let section = '';
    return NAV.map((n) => {
            const head = n.section !== section ? <div className="nav-section">{n.section}</div> : null;
            section = n.section;
            const active = isActive(n.href);
            return (
              <div key={n.href}>
                {head}
                <Link href={n.href} className={`nav-link ${active ? 'active' : ''}`}>
                  {active && <motion.span layoutId={pill} className="pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                  <span className="icon"><n.icon size={16} strokeWidth={1.9} /></span>
                  {n.label}
                  {(() => {
                    const c = n.href === '/approvals' ? pending : n.href === '/inbox' ? inbox : n.href === '/insights' ? insights : 0;
                    return c > 0 ? (
                      <motion.span key={c} className="count" initial={{ scale: 0 }} animate={{ scale: 1 }}>
                        {c}
                      </motion.span>
                    ) : null;
                  })()}
                </Link>
              </div>
            );
    });
  };
  const tabs = ['/', '/content', '/competitors', '/inbox'];
  return (
    <ToastProvider>
      <AppBackdrop app={currentApp} />
      <div className="layout">
        <aside className="sidebar">
          <div className="side-brand">
            <Link href="/" aria-label="Orbitry home"><OrbitryLogo size={24} /></Link>
            <a href="https://github.com/badirj/orbitry" target="_blank" rel="noreferrer" className="gh-link" title="Orbitry on GitHub" aria-label="Orbitry on GitHub">
              <span className="brand-glyph" style={{ WebkitMaskImage: 'url(/logos/github.svg)', maskImage: 'url(/logos/github.svg)', width: 15, height: 15 }} />
            </a>
          </div>
          <AppSwitcher workspace={workspace?.name} />
          <nav className="nav-scroll">{nav('nav-pill')}</nav>
          <div className="spacer" />
          <SideExtras path={path} />
          {me && (
            <UserCard me={me} onLogout={logout} />
          )}
        </aside>
        <div>
          <div className="topbar">
            <button className="menu-btn" onClick={() => setDrawer(true)} aria-label="Open menu">
              <Menu size={18} />
            </button>
            <Link href="/" className="brand mobile-brand">
              <OrbitryMark size={26} />
            </Link>
            <button className="search-trigger" onClick={() => setPalette(true)} aria-label="Open command palette">
              <Search size={14} /> Search or jump to… <kbd>Ctrl K</kbd>
            </button>
          </div>
          <main>
            <motion.div key={path} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
              {page && (
                <div className="crumb">
                  <span className="crumb-icon"><page.icon size={13} strokeWidth={2.2} /></span>
                  {page.section}
                </div>
              )}
              {me?.user && me.user.emailVerified === false && cloud && <VerifyBanner email={me.user.email} />}
              {me && !needsOnboarding ? children(me) : <Skeleton />}
            </motion.div>
          </main>
        </div>
      </div>
      <AnimatePresence>
        {drawer && (
          <>
            <motion.div className="drawer-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} />
            <motion.aside
              className="drawer"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 40 }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={{ left: 0.6, right: 0 }}
              onDragEnd={(_, i) => i.offset.x < -80 && setDrawer(false)}
            >
              <AppSwitcher workspace={workspace?.name} />
              <nav className="nav-scroll">{nav('drawer-pill')}</nav>
              <div className="spacer" />
              <SideExtras path={path} />
              {me && (
                <UserCard me={me} onLogout={logout} />
              )}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
      <nav className="tabbar" aria-label="Main">
        {tabs.map((href) => {
          const n = NAV.find((x) => x.href === href)!;
          const active = isActive(href);
          return (
            <Link key={href} href={href} className={`tabbar-item ${active ? 'on' : ''}`}>
              {active && <motion.span layoutId="tabbar-pill" className="tabbar-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              <span className="icon"><n.icon size={16} strokeWidth={1.9} /></span>
              <span className="label">{n.label}</span>
              {href === '/inbox' && inbox > 0 && <span className="dot" />}
            </Link>
          );
        })}
        <button className={`tabbar-item`} onClick={() => setDrawer(true)}>
          <span className="icon"><Menu size={18} /></span>
          <span className="label">More</span>
        </button>
      </nav>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <UpgradeDialog />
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

function UserCard({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const label = me.user?.name ?? me.user?.email ?? '';
  const billing = useBilling();
  const plan = billing?.cloud ? billing.plans.find((p) => p.id === billing.plan)?.name : null;
  return (
    <div className="me">
      <Link href="/settings/account" className="me-link" title="Account settings">
        <span className="avatar">{label.slice(0, 1).toUpperCase()}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="ellipsis" style={{ color: 'var(--text)', fontWeight: 550 }}>{me.user?.name ?? 'Signed in'}</div>
          <div className="ellipsis">{plan ? `${plan} plan` : me.user?.email}</div>
        </div>
      </Link>
      <button className="icon-btn" onClick={onLogout} aria-label="Sign out" title="Sign out">
        <LogOut size={15} />
      </button>
    </div>
  );
}
