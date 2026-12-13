'use client';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Pages that work signed out: a 401 there is expected, not a reason to redirect. */
const PUBLIC_PAGES = /^\/(login|forgot-password|reset-password|verify-email|invite|site|pricing|privacy|terms)(\/|$)/;

export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'x-orbitry-client': 'web',
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 401 && typeof window !== 'undefined' && !PUBLIC_PAGES.test(window.location.pathname)) {
    // Signed-out visitors at the root see the product page (hosted service) or the sign-in.
    window.location.href = window.location.pathname === '/' ? '/site' : '/login';
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (res.status === 402 && typeof window !== 'undefined') {
    // A plan limit: the shell shows the upgrade dialog.
    window.dispatchEvent(new CustomEvent('orbitry:upgrade', { detail: { message: json?.error?.message, ...json?.error?.details } }));
  }
  if (!res.ok) throw new ApiError(res.status, json?.error?.message ?? `Request failed (${res.status})`);
  return json as T;
}

export const fmt = {
  usd: (v?: number | null) =>
    v === undefined || v === null ? '–' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }),
  usd2: (v?: number | null) =>
    v === undefined || v === null ? '–' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  num: (v?: number | null) => (v === undefined || v === null ? '–' : Math.round(v).toLocaleString('en-US')),
  pct: (v?: number | null) => (v === undefined || v === null ? '–' : `${(v * 100).toFixed(1)}%`),
  ratio: (v?: number | null) => (v === undefined || v === null ? '–' : `${v.toFixed(2)}×`),
  date: (v?: string | null) => (v ? new Date(v).toLocaleString('en-US') : 'never'),
  ago: (v?: string | null) => {
    if (!v) return 'never';
    const s = Math.max(0, (Date.now() - new Date(v).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return `${Math.floor(s / 86400)} d ago`;
  },
};

/** Open a connection form on the current app page without reloading (see AddConnection). */
export function openConnect(e: { preventDefault(): void }, provider: string) {
  e.preventDefault();
  const url = new URL(window.location.href);
  url.searchParams.set('connect', provider);
  url.hash = 'connect';
  window.history.replaceState(null, '', url);
  window.dispatchEvent(new Event('orbitry:connect'));
}
