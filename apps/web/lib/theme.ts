'use client';

import { useEffect, useState } from 'react';
import { THEME_KEY } from './theme-script';

export type Theme = 'light' | 'dark';

const current = (): Theme => (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

/** The light or dark theme, shared by every toggle on the page and remembered per browser. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>('light');
  useEffect(() => {
    setTheme(current());
    const on = () => setTheme(current());
    window.addEventListener('orbitry:theme', on);
    return () => window.removeEventListener('orbitry:theme', on);
  }, []);
  const toggle = () => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    if (next === 'dark') document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    try {
      if (next === 'dark') localStorage.setItem(THEME_KEY, 'dark');
      else localStorage.removeItem(THEME_KEY);
    } catch {
      // Private mode: the choice lasts for this page only.
    }
    window.dispatchEvent(new Event('orbitry:theme'));
  };
  return [theme, toggle];
}
