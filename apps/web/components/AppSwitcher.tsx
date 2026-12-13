'use client';

import { Check, ChevronsUpDown, LayoutGrid, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useApps, useCurrentApp } from '@/lib/current-app';
import { AppIcon } from './Logo';

/** Top-left switcher: pick the app you are working on, or all apps. */
export function AppSwitcher({ workspace, compact = false }: { workspace?: string; compact?: boolean }) {
  const apps = useApps();
  const { app, appId, setAppId } = useCurrentApp(apps);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => (window.removeEventListener('mousedown', close), window.removeEventListener('keydown', esc));
  }, [open]);

  const pick = (id: string) => {
    setAppId(id);
    setOpen(false);
  };

  return (
    <div className={`switcher ${compact ? 'compact' : ''}`} ref={box}>
      <button className="switcher-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} aria-label="Switch app" title={compact ? (app?.name ?? 'All apps') : undefined}>
        {app ? <AppIcon src={app.iconUrl} name={app.name} size={30} /> : <span className="switcher-all"><LayoutGrid size={15} /></span>}
        {!compact && (
          <>
            <span className="switcher-text">
              <span className="switcher-name">{app?.name ?? 'All apps'}</span>
              <span className="switcher-sub">{workspace ?? ' '}</span>
            </span>
            <ChevronsUpDown size={14} className="switcher-chev" />
          </>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="switcher-menu"
            role="listbox"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 520, damping: 36 }}
          >
            <div className="switcher-label">Apps</div>
            <button className="switcher-item" role="option" aria-selected={!appId} onClick={() => pick('')}>
              <span className="switcher-all small"><LayoutGrid size={13} /></span>
              All apps
              {!appId && <Check size={14} className="tick" />}
            </button>
            {apps?.map((a) => (
              <button key={a.id} className="switcher-item" role="option" aria-selected={a.id === appId} onClick={() => pick(a.id)}>
                <AppIcon src={a.iconUrl} name={a.name} size={22} />
                <span className="ellipsis">{a.name}</span>
                {a.id === appId && <Check size={14} className="tick" />}
              </button>
            ))}
            <div className="switcher-sep" />
            <button className="switcher-item" onClick={() => (setOpen(false), router.push('/welcome'))}>
              <span className="switcher-all small"><Plus size={13} /></span>
              Add an app
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
