'use client';

import { animate, motion, useInView, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { useEffect, useMemo, useRef } from 'react';

export const spring = { type: 'spring', stiffness: 380, damping: 32 } as const;
export const ease = [0.22, 1, 0.36, 1] as const;

/** Number that counts up from its previous value when it changes or scrolls into view. */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString(), duration = 1.1 }: { value: number; format?: (n: number) => string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (n) => format(n));
  useEffect(() => {
    if (!inView) return;
    if (reduce) return mv.set(value);
    const controls = animate(mv, value, { duration, ease });
    return () => controls.stop();
  }, [value, inView, reduce]);
  return <motion.span ref={ref}>{text}</motion.span>;
}

/** Sparkline that draws itself, with a soft gradient fill. */
export function Sparkline({ data, color = 'var(--accent)', id }: { data: number[]; color?: string; id: string }) {
  const { line, area } = useMemo(() => {
    const w = 100;
    const h = 40;
    const max = Math.max(...data, 1);
    const min = Math.min(...data, 0);
    const pts = data.map((v, i) => [(i / Math.max(data.length - 1, 1)) * w, h - ((v - min) / (max - min || 1)) * (h - 4) - 2] as const);
    // Smooth with a simple Catmull-Rom to Bezier pass.
    let d = `M${pts[0]?.[0] ?? 0},${pts[0]?.[1] ?? h}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] ?? pts[i]!;
      const p1 = pts[i]!;
      const p2 = pts[i + 1]!;
      const p3 = pts[i + 2] ?? p2;
      d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    }
    return { line: d, area: `${d} L${w},${h} L0,${h} Z` };
  }, [data]);
  return (
    <svg className="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={`g-${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path d={area} fill={`url(#g-${id})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6, duration: 0.8 }} />
      <motion.path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.2, ease }}
      />
    </svg>
  );
}

/** Children fade and rise in one after another. */
export function Stagger({ children, className, style, delay = 0 }: { children: React.ReactNode; className?: string; style?: React.CSSProperties; delay?: number }) {
  return (
    <motion.div
      className={className}
      style={style}
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: delay } } }}
    >
      {children}
    </motion.div>
  );
}

export const item = {
  hidden: { opacity: 0, y: 14, filter: 'blur(4px)' },
  show: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.5, ease } },
};

export function Item({ children, className, style, ...rest }: { children: React.ReactNode; className?: string; style?: React.CSSProperties } & Record<string, unknown>) {
  return (
    <motion.div className={className} style={style} variants={item} whileHover={className?.includes('interactive') ? { y: -3 } : undefined} {...rest}>
      {children}
    </motion.div>
  );
}
