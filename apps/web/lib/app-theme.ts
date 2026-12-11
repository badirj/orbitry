'use client';

import { useEffect, useState } from 'react';

/**
 * Every app gets its own look: colors read from its store icon, and a background pattern
 * picked from its id so it never changes between visits.
 */
export interface Palette {
  /** Main hue, saturation and lightness of the icon. */
  h: number;
  s: number;
  /** Second hue: the next strongest color in the icon, or a neighbour of the first. */
  h2: number;
  s2: number;
  /** True when the icon is grey or black and white. */
  mono: boolean;
}

export const PATTERNS = ['grid', 'dots', 'cross', 'diagonal', 'iso', 'rings', 'waves', 'graph'] as const;
export type Pattern = (typeof PATTERNS)[number];

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 2166136261);
export const patternFor = (id: string): Pattern => PATTERNS[hash(id) % PATTERNS.length]!;

export function fallbackPalette(seed: string): Palette {
  const h = hash(seed) % 360;
  return { h, s: 70, h2: (h + 48) % 360, s2: 70, mono: false };
}

/** hsla() for a palette color: `tone(p, 'a', 60, 0.2)`. */
export function tone(p: Palette, which: 'a' | 'b', l: number, alpha = 1) {
  const [h, s] = which === 'a' ? [p.h, p.s] : [p.h2, p.s2];
  return `hsla(${Math.round(h)} ${Math.round(s)}% ${l}% / ${alpha})`;
}

const memory = new Map<string, Palette>();
const LS = 'orbitry:pal:v1:';

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l] as const;
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l] as const;
}

/** Bucket the icon's pixels by hue, weighting vivid mid-tone pixels; greys are ignored. */
export function paletteFromPixels(data: Uint8ClampedArray, seed: string): Palette {
  const buckets = Array.from({ length: 24 }, () => ({ w: 0, x: 0, y: 0, s: 0 }));
  let colorful = 0;
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 200) continue;
    total++;
    const [h, s, l] = rgbToHsl(data[i]!, data[i + 1]!, data[i + 2]!);
    if (s < 0.22 || l < 0.12 || l > 0.93) continue;
    colorful++;
    const w = s * (1 - Math.abs(l - 0.55) * 1.4);
    if (w <= 0) continue;
    const b = buckets[Math.floor(h / 15) % 24]!;
    b.w += w;
    b.x += Math.cos((h * Math.PI) / 180) * w;
    b.y += Math.sin((h * Math.PI) / 180) * w;
    b.s += s * w;
  }
  if (!total || colorful / total < 0.04) {
    const f = fallbackPalette(seed);
    return { ...f, s: 18, s2: 22, mono: true };
  }
  const ranked = buckets.map((b, i) => ({ ...b, i })).filter((b) => b.w > 0).sort((a, b) => b.w - a.w);
  const hueOf = (b: (typeof ranked)[number]) => ((Math.atan2(b.y, b.x) * 180) / Math.PI + 360) % 360;
  const top = ranked[0]!;
  const h = hueOf(top);
  const s = Math.min(92, Math.max(55, (top.s / top.w) * 100));
  const second = ranked.find((b) => {
    const d = Math.abs(hueOf(b) - h);
    return Math.min(d, 360 - d) > 32 && b.w > top.w * 0.12;
  });
  const h2 = second ? hueOf(second) : (h + 42) % 360;
  const s2 = second ? Math.min(92, Math.max(50, (second.s / second.w) * 100)) : s;
  return { h, s, h2, s2, mono: false };
}

function read(key: string): Palette | null {
  if (memory.has(key)) return memory.get(key)!;
  try {
    const v = localStorage.getItem(LS + key);
    if (v) {
      const p = JSON.parse(v) as Palette;
      memory.set(key, p);
      return p;
    }
  } catch {}
  return null;
}

/** Colors for an app: from its icon when it has one (store CDNs allow CORS), else from its name. */
export function usePalette(app: { id: string; name: string; iconUrl: string | null } | null): Palette | null {
  const key = app ? app.iconUrl ?? `name:${app.name}` : '';
  const [pal, setPal] = useState<Palette | null>(() => (app ? (typeof window === 'undefined' ? null : read(key)) ?? fallbackPalette(app.name) : null));
  useEffect(() => {
    if (!app) return setPal(null);
    const cached = read(key);
    if (cached) return setPal(cached);
    setPal(fallbackPalette(app.name));
    if (!app.iconUrl) return;
    let live = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 32;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, 32, 32);
        const p = paletteFromPixels(g.getImageData(0, 0, 32, 32).data, app.name);
        memory.set(key, p);
        try {
          localStorage.setItem(LS + key, JSON.stringify(p));
        } catch {}
        if (live) setPal(p);
      } catch {
        // A host without CORS taints the canvas: keep the name-based colors.
      }
    };
    img.src = app.iconUrl;
    return () => {
      live = false;
    };
  }, [key]);
  return pal;
}
