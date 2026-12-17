'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, CalendarDays, CreditCard, Moon, Sun, UserRound, ChartNoAxesCombined, CircleCheckBig, Clapperboard, Crosshair, House, Inbox, KeyRound, LayoutGrid, Lightbulb, Plug, Plus, Search, ShieldCheck, Sparkles, Star, Target, Users, Zap, type LucideIcon } from 'lucide-react';
import { api } from '@/lib/api';
import { useTheme } from '@/lib/theme';

interface Cmd { id: string; group: string; label: string; hint?: React.ReactNode; run: () => void }

export const NAV: { href: string; label: string; icon: LucideIcon; section: string }[] = [
  { href: '/', label: 'Home', icon: House, section: 'Overview' },
  { href: '/apps', label: 'Apps', icon: LayoutGrid, section: 'Overview' },
  { href: '/insights', label: 'Insights', icon: Lightbulb, section: 'Overview' },
  { href: '/goals', label: 'Goals', icon: Target, section: 'Overview' },
  { href: '/performance', label: 'Performance', icon: ChartNoAxesCombined, section: 'Overview' },
  { href: '/calendar', label: 'Calendar', icon: CalendarDays, section: 'Overview' },
  { href: '/content', label: 'Content', icon: Sparkles, section: 'Grow' },
  { href: '/inbox', label: 'Inbox', icon: Inbox, section: 'Grow' },
  { href: '/competitors', label: 'Competitors', icon: Crosshair, section: 'Grow' },
  { href: '/aso', label: 'App Store', icon: Search, section: 'Grow' },
  { href: '/reviews', label: 'Reviews', icon: Star, section: 'Grow' },
  { href: '/approvals', label: 'Approvals', icon: CircleCheckBig, section: 'Grow' },
  { href: '/rules', label: 'Rules', icon: Zap, section: 'Grow' },
  { href: '/connectors', label: 'Connectors', icon: Plug, section: 'Platform' },
  { href: '/agents', label: 'AI agents', icon: Bot, section: 'Platform' },
  { href: '/settings/api-keys', label: 'API keys', icon: KeyRound, section: 'Platform' },
  { href: '/settings/team', label: 'Team', icon: Users, section: 'Platform' },
  { href: '/settings/guardrails', label: 'Guardrails', icon: ShieldCheck, section: 'Platform' },
];

/** ⌘K / Ctrl+K: jump anywhere, open any app. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [apps, setApps] = useState<{ id: string; name: string }[]>([]);
  const [connectors, setConnectors] = useState<{ id: string; name: string }[]>([]);
  const [theme, toggleTheme] = useTheme();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setSel(0);
    api<{ data: { id: string; name: string }[] }>('/apps').then((r) => setApps(r.data)).catch(() => {});
    api<{ data: { id: string; name: string }[] }>('/connectors').then((r) => setConnectors(r.data)).catch(() => {});
    setTimeout(() => input.current?.focus(), 10);
  }, [open]);

  const go = (href: string) => () => {
    onClose();
    router.push(href);
  };
  const cmds = useMemo<Cmd[]>(
    () => [
      ...NAV.map((n) => ({ id: n.href, group: 'Go to', label: n.label, hint: <n.icon size={15} />, run: go(n.href) })),
      ...apps.map((a) => ({ id: a.id, group: 'Apps', label: a.name, hint: <LayoutGrid size={15} />, run: go(`/apps/${a.id}`) })),
      { id: 'new-post', group: 'Create', label: 'New post', hint: <Plus size={15} />, run: go('/content') },
      { id: 'new-video', group: 'Create', label: 'Render a video', hint: <Clapperboard size={15} />, run: go('/content#videos') },
      { id: 'new-rule', group: 'Create', label: 'Automation rule', hint: <Zap size={15} />, run: go('/rules') },
      { id: 'new-app', group: 'Create', label: 'Add an app', hint: <Plus size={15} />, run: go('/welcome') },
      { id: '/settings/account', group: 'Settings', label: 'Account', hint: <UserRound size={15} />, run: go('/settings/account') },
      { id: '/settings/billing', group: 'Settings', label: 'Plan and billing', hint: <CreditCard size={15} />, run: go('/settings/billing') },
      {
        id: 'theme',
        group: 'Settings',
        label: theme === 'dark' ? 'Light theme' : 'Dark theme',
        hint: theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />,
        run: () => (toggleTheme(), onClose()),
      },
      // Connecting a source opens its form on the current app's page (or the first app).
      ...connectors.map((c) => {
        const appId = (typeof window !== 'undefined' && localStorage.getItem('orbitry:app')) || apps[0]?.id;
        const target = apps.some((a) => a.id === appId) ? appId : apps[0]?.id;
        return { id: `connect:${c.id}`, group: 'Connect', label: `Connect ${c.name}`, hint: <Plug size={15} />, run: go(target ? `/apps/${target}?connect=${c.id}` : '/welcome') };
      }),
    ],
    [apps, connectors, theme],
  );
  // The long list of sources only shows up once you type.
  const shown = cmds.filter((c) => (q ? c.label.toLowerCase().includes(q.toLowerCase()) || c.group.toLowerCase().includes(q.toLowerCase()) : c.group !== 'Connect'));

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(s + 1, shown.length - 1)));
    else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)));
    else if (e.key === 'Enter') shown[sel]?.run();
    else if (e.key === 'Escape') onClose();
  }

  let lastGroup = '';
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="overlay" onMouseDown={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
          <motion.div
            className="palette"
            role="dialog"
            aria-label="Command palette"
            onMouseDown={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 500, damping: 34 }}
          >
            <input ref={input} autoFocus value={q} onChange={(e) => (setQ(e.target.value), setSel(0))} onKeyDown={onKey} placeholder="Search pages, apps, actions…" />
            <div className="items">
              {shown.length === 0 && <div className="group">Nothing found</div>}
              {shown.map((c, i) => {
                const header = c.group !== lastGroup ? <div className="group">{c.group}</div> : null;
                lastGroup = c.group;
                return (
                  <div key={c.id}>
                    {header}
                    <div className={`item ${i === sel ? 'on' : ''}`} onMouseEnter={() => setSel(i)} onClick={c.run}>
                      {i === sel && <motion.div layoutId="palette-hl" className="hl" transition={{ type: 'spring', stiffness: 600, damping: 40 }} />}
                      <span style={{ width: 18, display: 'grid', placeItems: 'center', color: 'var(--muted)' }}>{c.hint}</span>
                      <span>{c.label}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
