'use client';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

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
  if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
    window.location.href = '/login';
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error?.message ?? `Request failed (${res.status})`);
  return json as T;
}

export const fmt = {
  usd: (v?: number | null) =>
    v === undefined || v === null ? '–' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }),
  num: (v?: number | null) => (v === undefined || v === null ? '–' : Math.round(v).toLocaleString('en-US')),
  pct: (v?: number | null) => (v === undefined || v === null ? '–' : `${(v * 100).toFixed(1)}%`),
  ratio: (v?: number | null) => (v === undefined || v === null ? '–' : `${v.toFixed(2)}×`),
  date: (v?: string | null) => (v ? new Date(v).toLocaleString() : 'never'),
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
