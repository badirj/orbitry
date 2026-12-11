'use client';

import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId } from 'react';
import { patternFor, tone, usePalette, type Palette, type Pattern } from '@/lib/app-theme';

type AppRef = { id: string; name: string; iconUrl: string | null };

/** One tile of an app's background pattern, drawn in its main color. */
function PatternDef({ id, pattern, p, scale = 1 }: { id: string; pattern: Pattern; p: Palette; scale?: number }) {
  const line = tone(p, 'a', 68, p.mono ? 0.16 : 0.2);
  const soft = tone(p, 'a', 68, p.mono ? 0.07 : 0.09);
  const accent = tone(p, 'b', 70, 0.3);
  const t = `scale(${scale})`;
  switch (pattern) {
    case 'grid':
      return (
        <pattern id={id} width="44" height="44" patternUnits="userSpaceOnUse" patternTransform={t}>
          <path d="M44 0H0V44" fill="none" stroke={line} strokeWidth="1" />
        </pattern>
      );
    case 'graph':
      return (
        <pattern id={id} width="160" height="160" patternUnits="userSpaceOnUse" patternTransform={t}>
          <path d="M32 0V160M64 0V160M96 0V160M128 0V160M0 32H160M0 64H160M0 96H160M0 128H160" fill="none" stroke={soft} strokeWidth="1" />
          <path d="M160 0H0V160" fill="none" stroke={line} strokeWidth="1.2" />
        </pattern>
      );
    case 'dots':
      return (
        <pattern id={id} width="20" height="20" patternUnits="userSpaceOnUse" patternTransform={t}>
          <circle cx="10" cy="10" r="1.25" fill={tone(p, 'a', 72, p.mono ? 0.3 : 0.36)} />
        </pattern>
      );
    case 'cross':
      return (
        <pattern id={id} width="40" height="40" patternUnits="userSpaceOnUse" patternTransform={t}>
          <path d="M20 15.5V24.5M15.5 20H24.5" stroke={tone(p, 'a', 70, 0.32)} strokeWidth="1.3" strokeLinecap="round" />
          <circle cx="0" cy="0" r="1" fill={accent} />
        </pattern>
      );
    case 'diagonal':
      return (
        <pattern id={id} width="14" height="14" patternUnits="userSpaceOnUse" patternTransform={`rotate(38) ${t}`}>
          <path d="M0 0V14" stroke={line} strokeWidth="1" />
        </pattern>
      );
    case 'iso':
      return (
        <pattern id={id} width="28" height="48.5" patternUnits="userSpaceOnUse" patternTransform={t}>
          <path d="M0 0L28 48.5M28 0L0 48.5M0 24.25H28" fill="none" stroke={soft} strokeWidth="1" />
          <circle cx="14" cy="24.25" r="1.2" fill={tone(p, 'a', 72, 0.32)} />
        </pattern>
      );
    case 'waves':
      return (
        <pattern id={id} width="96" height="22" patternUnits="userSpaceOnUse" patternTransform={t}>
          <path d="M0 11C16 2 32 2 48 11S80 20 96 11" fill="none" stroke={line} strokeWidth="1.1" />
        </pattern>
      );
    default:
      return null;
  }
}

/** Concentric orbits around a point: the one pattern that is not a repeating tile. */
function Rings({ p, cx, cy, count = 22, gap = 46 }: { p: Palette; cx: string; cy: string; count?: number; gap?: number }) {
  return (
    <g>
      {Array.from({ length: count }, (_, i) => (
        <circle key={i} cx={cx} cy={cy} r={60 + i * gap} fill="none" stroke={tone(p, i % 4 === 3 ? 'b' : 'a', 68, i % 4 === 3 ? 0.22 : 0.15)} strokeWidth="1" strokeDasharray={i % 3 === 1 ? '2 6' : undefined} />
      ))}
    </g>
  );
}

function Layers({ app, p, mode }: { app: AppRef; p: Palette; mode: 'page' | 'card' }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const pattern = patternFor(app.id);
  const card = mode === 'card';
  const glow = card
    ? `radial-gradient(120% 90% at 100% 0%, ${tone(p, 'a', 55, 0.34)}, transparent 60%), radial-gradient(90% 80% at 0% 100%, ${tone(p, 'b', 50, 0.2)}, transparent 65%)`
    : `radial-gradient(52vmax 30vmax at 72% -6%, ${tone(p, 'a', 55, 0.2)}, transparent 64%), radial-gradient(34vmax 26vmax at 4% 10%, ${tone(p, 'b', 52, 0.1)}, transparent 62%), radial-gradient(40vmax 26vmax at 96% 96%, ${tone(p, 'a', 50, 0.06)}, transparent 60%)`;
  return (
    <>
      <div className="bd-glow" style={{ background: glow }} />
      <svg className="bd-pattern" width="100%" height="100%" aria-hidden>
        {pattern === 'rings' ? (
          <Rings p={p} cx={card ? '100%' : '82%'} cy={card ? '0%' : '-6%'} count={card ? 10 : 24} gap={card ? 26 : 46} />
        ) : (
          <>
            <defs>
              <PatternDef id={`${uid}t`} pattern={pattern} p={p} scale={card ? 0.75 : 1} />
            </defs>
            <rect width="100%" height="100%" fill={`url(#${uid}t)`} />
          </>
        )}
      </svg>
      {!card && <div className="bd-horizon" style={{ background: `linear-gradient(90deg, transparent, ${tone(p, 'a', 65, 0.45)}, ${tone(p, 'b', 65, 0.35)}, transparent)` }} />}
    </>
  );
}

/**
 * The selected app's background behind every page: its colors as a soft glow and its own
 * pattern fading out from the top. Cross-fades when you switch apps.
 */
export function AppBackdrop({ app }: { app: AppRef | null }) {
  const p = usePalette(app);
  useEffect(() => {
    const root = document.documentElement;
    if (app && p) {
      root.dataset.appTheme = 'on';
      root.style.setProperty('--app-a', tone(p, 'a', 64));
      root.style.setProperty('--app-b', tone(p, 'b', 64));
      root.style.setProperty('--app-glow', tone(p, 'a', 60, 0.35));
    } else {
      delete root.dataset.appTheme;
      for (const v of ['--app-a', '--app-b', '--app-glow']) root.style.removeProperty(v);
    }
  }, [app?.id, p?.h, p?.h2]);
  return (
    <div className="app-backdrop" aria-hidden>
      <AnimatePresence>
        {app && p && (
          <motion.div key={`${app.id}:${Math.round(p.h)}`} className="bd-layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.7, ease: 'easeOut' }}>
            <Layers app={app} p={p} mode="page" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The same identity inside a card or banner: put it first in a `position: relative` box. */
export function AppCover({ app }: { app: AppRef }) {
  const p = usePalette(app);
  if (!p) return null;
  return (
    <div className="app-cover" aria-hidden>
      <Layers app={app} p={p} mode="card" />
    </div>
  );
}
