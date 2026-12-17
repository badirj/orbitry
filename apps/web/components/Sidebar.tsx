'use client';

import {
  Bot,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronLeft,
  CircleCheckBig,
  CreditCard,
  Crosshair,
  House,
  Inbox,
  KeyRound,
  LayoutGrid,
  Lightbulb,
  LogOut,
  Moon,
  MoreHorizontal,
  Plug,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Target,
  UserRound,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useBilling, type LimitKey } from '@/lib/billing';
import { unseenChanges } from '@/lib/changelog';
import { useTheme } from '@/lib/theme';
import { AppSwitcher } from './AppSwitcher';
import { OrbitryMark } from './Brand';

export interface SideCounts {
  insights: number;
  inbox: number;
  pending: number;
}

interface Item {
  href: string;
  label: string;
  icon: LucideIcon;
  count?: keyof SideCounts;
  /** Pages shown as a small tree under the item, like the settings pages. */
  children?: { href: string; label: string; icon: LucideIcon }[];
}

const SECTIONS: { title: string; items: Item[] }[] = [
  {
    title: 'Overview',
    items: [
      { href: '/', label: 'Home', icon: House },
      { href: '/apps', label: 'Apps', icon: LayoutGrid },
      { href: '/insights', label: 'Insights', icon: Lightbulb, count: 'insights' },
      { href: '/goals', label: 'Goals', icon: Target },
      { href: '/performance', label: 'Performance', icon: ChartNoAxesCombined },
      { href: '/calendar', label: 'Calendar', icon: CalendarDays },
    ],
  },
  {
    title: 'Grow',
    items: [
      { href: '/content', label: 'Content', icon: Sparkles },
      { href: '/inbox', label: 'Inbox', icon: Inbox, count: 'inbox' },
      { href: '/competitors', label: 'Competitors', icon: Crosshair },
      { href: '/aso', label: 'App Store', icon: Search },
      { href: '/reviews', label: 'Reviews', icon: Star },
      { href: '/approvals', label: 'Approvals', icon: CircleCheckBig, count: 'pending' },
      { href: '/rules', label: 'Rules', icon: Zap },
    ],
  },
  {
    title: 'Platform',
    items: [
      { href: '/connectors', label: 'Connectors', icon: Plug },
      { href: '/agents', label: 'AI agents', icon: Bot },
      {
        href: '/settings',
        label: 'Settings',
        icon: Settings,
        children: [
          { href: '/settings/account', label: 'Account', icon: UserRound },
          { href: '/settings/team', label: 'Team', icon: Users },
          { href: '/settings/billing', label: 'Plan and billing', icon: CreditCard },
          { href: '/settings/api-keys', label: 'API keys', icon: KeyRound },
          { href: '/settings/guardrails', label: 'Guardrails', icon: ShieldCheck },
        ],
      },
    ],
  },
];

const spring = { type: 'spring', stiffness: 500, damping: 40 } as const;
const AI_SEEN = 'orbitry:ai-seen';

/** The section the current page is in, for the vertical label on the rail. */
export function sectionOf(path: string) {
  for (const s of SECTIONS) for (const i of s.items) if (i.href === '/' ? path === '/' : path.startsWith(i.href)) return s.title;
  return '';
}

/**
 * The sidebar: a floating panel with the app switcher, search, grouped pages and the plan card on
 * the left, and a light rail of quick actions on the right that the current page joins like a tab.
 * Collapses to icons only. The phone drawer reuses it without the rail.
 */
export function SidebarBody({
  path,
  counts,
  workspace,
  user,
  collapsed = false,
  rail = true,
  onToggle,
  onSearch,
  onLogout,
}: {
  path: string;
  counts: SideCounts;
  workspace?: string;
  user: { name: string | null; email: string } | null;
  collapsed?: boolean;
  rail?: boolean;
  onToggle?: () => void;
  onSearch: () => void;
  onLogout: () => void;
}) {
  const isActive = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [unseen, setUnseen] = useState(0);
  const [aiNew, setAiNew] = useState(false);
  useEffect(() => {
    const read = () => {
      setUnseen(unseenChanges());
      setAiNew(!localStorage.getItem(AI_SEEN));
    };
    read();
    if (path === '/agents') {
      localStorage.setItem(AI_SEEN, '1');
      setAiNew(false);
    }
    window.addEventListener('orbitry:changelog-seen', read);
    return () => window.removeEventListener('orbitry:changelog-seen', read);
  }, [path]);
  const [theme, toggleTheme] = useTheme();
  const pill = rail ? 'side-pill' : 'drawer-pill';
  // On short screens the current page can sit below the fold: bring it into view.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    // Runs again when the list changes size, such as when the plan card appears below it.
    const fit = () => {
      const el = nav.querySelector<HTMLElement>('.side-leaf.on') ?? nav.querySelector<HTMLElement>('.side-link.active');
      if (!el) return;
      const n = nav.getBoundingClientRect();
      const e = el.getBoundingClientRect();
      if (e.bottom > n.bottom - 24) nav.scrollTop += e.bottom - n.bottom + 40;
      else if (e.top < n.top) nav.scrollTop -= n.top - e.top + 16;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [path, collapsed]);
  const section = sectionOf(path);

  return (
    <div className={`side-shell ${collapsed ? 'collapsed' : ''} ${rail ? 'with-rail' : ''}`}>
      <div className="side-main">
        <div className="side-head">
          <Link href="/" className="side-logo" aria-label="Orbitry home">
            <span className="side-logo-tile"><OrbitryMark size={22} /></span>
            {!collapsed && (
              <span className="side-logo-text">
                <b>Orbitry</b>
                <span>Growth workspace</span>
              </span>
            )}
          </Link>
          {onToggle && (
            <button className="side-collapse" onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand' : 'Collapse'}>
              <ChevronLeft size={14} />
            </button>
          )}
        </div>

        <div className="side-switch"><AppSwitcher workspace={workspace} compact={collapsed} /></div>

        <button className="side-search" onClick={onSearch} title="Search (Ctrl K)">
          <Search size={14} />
          {!collapsed && (
            <>
              <span>Search…</span>
              <kbd>Ctrl K</kbd>
            </>
          )}
        </button>

        <nav className="side-nav" aria-label="Main" ref={navRef}>
          {SECTIONS.map((s) => (
            <div key={s.title} className="side-section">
              {collapsed ? <div className="side-divider" /> : <div className="side-label">{s.title}</div>}
              {s.items.map((it) => {
                const childActive = it.children?.some((c) => isActive(c.href)) ?? false;
                const active = it.children ? childActive : isActive(it.href);
                const expanded = !!it.children && !collapsed && (open[it.href] ?? childActive);
                const n = it.count ? counts[it.count] : 0;
                const body = (
                  <>
                    {active && (
                      <motion.span layoutId={pill} className="side-pill" transition={spring}>
                        {rail && !collapsed && <><i className="notch top" /><i className="notch bottom" /></>}
                      </motion.span>
                    )}
                    <span className="side-ico"><it.icon size={16} strokeWidth={1.9} /></span>
                    {!collapsed && <span className="side-text">{it.label}</span>}
                    {!collapsed && it.href === '/agents' && aiNew && <span className="new-pill">New</span>}
                    {n > 0 && (
                      <motion.span key={n} className="side-count" initial={{ scale: 0 }} animate={{ scale: 1 }}>
                        {n > 99 ? '99+' : n}
                      </motion.span>
                    )}
                    {it.children && !collapsed && <ChevronDown size={14} className={`side-chev ${expanded ? 'open' : ''}`} />}
                  </>
                );
                return (
                  <div key={it.href}>
                    {it.children && !collapsed ? (
                      <button className={`side-link ${active ? 'active' : ''}`} onClick={() => setOpen({ ...open, [it.href]: !expanded })} aria-expanded={expanded}>
                        {body}
                      </button>
                    ) : (
                      <Link
                        href={it.children ? it.children[0]!.href : it.href}
                        className={`side-link ${active ? 'active' : ''}`}
                        title={collapsed ? it.label : undefined}
                        aria-current={active ? 'page' : undefined}
                      >
                        {body}
                      </Link>
                    )}
                    <AnimatePresence initial={false}>
                      {expanded && (
                        <motion.div
                          className="side-tree"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                        >
                          {it.children!.map((c) => {
                            const on = isActive(c.href);
                            return (
                              <Link key={c.href} href={c.href} className={`side-leaf ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}>
                                <i className="leaf-dot" />
                                {c.label}
                              </Link>
                            );
                          })}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          ))}
        </nav>

        <PlanCard collapsed={collapsed} />
        {user && <UserCard user={user} collapsed={collapsed} onLogout={onLogout} />}
      </div>

      {rail && !collapsed && (
        <div className="side-rail">
          <Link href="/content" className="rail-btn primary" title="New post" aria-label="New post">
            <Plus size={16} />
          </Link>
          <button className="rail-btn" onClick={onSearch} title="Search (Ctrl K)" aria-label="Search">
            <Search size={15} />
          </button>
          <Link href="/changelog" className={`rail-btn ${path === '/changelog' ? 'on' : ''}`} title="What’s new" aria-label="What’s new">
            <Sparkles size={15} />
            {unseen > 0 && <i className="rail-dot" />}
          </Link>
          <a
            href="https://github.com/badirj/orbitry/issues/new?labels=idea&title=Idea%3A%20"
            target="_blank"
            rel="noreferrer"
            className="rail-btn"
            title="Request a feature"
            aria-label="Request a feature"
          >
            <Lightbulb size={15} />
          </a>
          <a href="https://github.com/badirj/orbitry" target="_blank" rel="noreferrer" className="rail-btn" title="Orbitry on GitHub" aria-label="Orbitry on GitHub">
            <span className="brand-glyph" style={{ WebkitMaskImage: 'url(/logos/github.svg)', maskImage: 'url(/logos/github.svg)', width: 15, height: 15 }} />
          </a>
          <button className="rail-btn" onClick={toggleTheme} title={theme === 'dark' ? 'Light theme' : 'Dark theme'} aria-label={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={theme} style={{ display: 'grid' }} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: 0.2 }}>
                {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              </motion.span>
            </AnimatePresence>
          </button>
          <span className="rail-space" />
          <AnimatePresence mode="wait">
            <motion.span key={section} className="rail-label" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>
              {section}
            </motion.span>
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

const LIMIT_NAME: Record<LimitKey, [string, string]> = { apps: ['app', 'apps'], connections: ['source', 'sources'], members: ['seat', 'seats'], competitors: ['competitor', 'competitors'] };
const limitText = (w: { k: LimitKey; used: number; max: number }) => `${w.used} of ${w.max} ${LIMIT_NAME[w.k][w.max === 1 ? 0 : 1]}`;

/** Free plan only: how close the workspace is to its limit, as a ring, with the upgrade button. */
function PlanCard({ collapsed }: { collapsed: boolean }) {
  const billing = useBilling();
  if (!billing?.cloud || billing.plan !== 'free') return null;
  // The limit the workspace is closest to.
  const worst = (Object.keys(billing.limits) as LimitKey[])
    .filter((k) => billing.limits[k])
    .map((k) => ({ k, used: billing.usage[k] ?? 0, max: billing.limits[k]! }))
    .sort((a, b) => b.used / b.max - a.used / a.max)[0];
  const pct = worst ? Math.min(1, worst.used / worst.max) : 0;
  // Over the limit (e.g. after a downgrade): what exists keeps working, adding more is refused.
  const over = !!worst && worst.used > worst.max;
  const full = !!worst && worst.used === worst.max;
  // Only promise an upgrade when a paid plan can actually be bought here.
  const canUpgrade = billing.canPurchase && billing.plans.some((p) => p.id !== 'free' && p.available);
  const status = !worst ? 'Upgrade for more' : over ? `Over the ${LIMIT_NAME[worst.k][0]} limit` : full ? `${limitText(worst)}: full` : `${limitText(worst)} used`;
  const r = 15;
  const c = 2 * Math.PI * r;
  const ring = (
    <svg width="38" height="38" viewBox="0 0 38 38" className={`plan-ring ${over ? 'over' : ''}`} aria-hidden>
      <circle cx="19" cy="19" r={r} className="track" />
      <motion.circle cx="19" cy="19" r={r} className="fill" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - pct) }} transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }} />
      <text x="19" y="22.5" textAnchor="middle">{worst ? `${worst.used}/${worst.max}` : ''}</text>
    </svg>
  );
  if (collapsed)
    return (
      <Link href="/settings/billing" className="plan-card mini" title={`Free plan: ${status}. ${canUpgrade ? 'Upgrade' : 'See plans'}`}>
        {ring}
      </Link>
    );
  return (
    <motion.div className={`plan-card ${over ? 'over' : ''}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      {ring}
      <span className="plan-text">
        <b>Free plan</b>
        <span title={over ? 'What you have keeps working; adding more needs a bigger plan.' : undefined}>{status}</span>
      </span>
      <Link href="/settings/billing" className={`plan-up ${canUpgrade ? '' : 'quiet'}`}>{canUpgrade ? 'Upgrade to Pro' : 'See plans'}</Link>
    </motion.div>
  );
}

function UserCard({ user, collapsed, onLogout }: { user: { name: string | null; email: string }; collapsed: boolean; onLogout: () => void }) {
  const [menu, setMenu] = useState(false);
  const [theme, toggleTheme] = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const billing = useBilling();
  const plan = billing?.cloud ? billing.plans.find((p) => p.id === billing.plan)?.name : null;
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => (window.removeEventListener('mousedown', close), window.removeEventListener('keydown', esc));
  }, [menu]);
  // Without a name, the part of the email before the @ reads better than a placeholder.
  const label = user.name ?? user.email.split('@')[0]!;
  const initials = label
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <div className="side-user" ref={box}>
      <button className="side-user-btn" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} title={collapsed ? user.email : undefined}>
        <span className="side-avatar">
          {initials}
          <i className="online" />
        </span>
        {!collapsed && (
          <>
            <span className="side-user-text">
              <b className="ellipsis">{label}</b>
              <span className="ellipsis">{plan ? `${plan} plan · ${user.email}` : user.email}</span>
            </span>
            <MoreHorizontal size={15} className="side-more" />
          </>
        )}
      </button>
      <AnimatePresence>
        {menu && (
          <motion.div
            className="side-user-menu"
            role="menu"
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 520, damping: 36 }}
          >
            <Link href="/settings/account" role="menuitem" onClick={() => setMenu(false)}><UserRound size={14} /> Account</Link>
            <Link href="/settings/billing" role="menuitem" onClick={() => setMenu(false)}><CreditCard size={14} /> Plan and billing</Link>
            <button role="menuitem" onClick={toggleTheme}>
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />} {theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </button>
            <div className="sep" />
            <button role="menuitem" onClick={onLogout}><LogOut size={14} /> Sign out</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
