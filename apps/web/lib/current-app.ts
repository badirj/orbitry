'use client';

import { useEffect, useState } from 'react';
import { api } from './api';

export interface AppLite {
  id: string;
  name: string;
  iconUrl: string | null;
  iosAppStoreId: string | null;
  iosBundleId: string | null;
  androidPackage: string | null;
}

const KEY = 'orbitry:app';
const EVENT = 'orbitry:app';
let cachedApps: AppLite[] | null = null;

/** Apps of the workspace, shared between pages so the switcher never flashes. */
export function useApps() {
  const [apps, setApps] = useState<AppLite[] | null>(cachedApps);
  useEffect(() => {
    const load = () => api<{ data: AppLite[] }>('/apps').then((r) => setApps((cachedApps = r.data))).catch(() => {});
    load();
    window.addEventListener('orbitry:apps', load);
    return () => window.removeEventListener('orbitry:apps', load);
  }, []);
  return apps;
}

/** Tell every open switcher the app list changed (after create, rename, delete). */
export const appsChanged = () => window.dispatchEvent(new Event('orbitry:apps'));

/**
 * The app the user is working on, kept in localStorage and shared across pages.
 * Empty string = all apps. Falls back to the first app when the stored one is gone.
 */
export function useCurrentApp(apps: AppLite[] | null) {
  const [id, setId] = useState<string>(() => (typeof window === 'undefined' ? '' : localStorage.getItem(KEY) ?? ''));
  useEffect(() => {
    const on = (e: Event) => setId((e as CustomEvent<string>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  const set = (next: string) => {
    localStorage.setItem(KEY, next);
    window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
  };
  const valid = apps && id && apps.some((a) => a.id === id) ? id : '';
  const app = apps?.find((a) => a.id === valid) ?? null;
  return { appId: valid, app, setAppId: set };
}
