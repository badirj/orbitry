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
};
