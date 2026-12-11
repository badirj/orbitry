/** Shared by the Goals page and the Home goals strip. */
export interface Goal {
  id: string;
  appId: string | null;
  app: { id: string; name: string; iconUrl: string | null } | null;
  metric: string;
  label: string;
  direction: 'at_least' | 'at_most';
  money: boolean;
  ratio: boolean;
  target: number;
  month: string;
  daysGone: number;
  daysInMonth: number;
  actual: number | null;
  forecast: number | null;
  status: 'achieved' | 'on_track' | 'at_risk' | 'off_track';
  perDay: number | null;
  daily: (number | null)[];
}

export function fmtGoal(v: number | null, g: Pick<Goal, 'metric' | 'money' | 'ratio'>) {
  if (v === null) return '–';
  if (g.metric === 'roas') return `${v.toFixed(2)}×`;
  if (g.ratio) return `$${v.toFixed(2)}`;
  const n = Math.round(v).toLocaleString('en-US');
  return g.money ? `$${n}` : n;
}
export function statusLabel(g: Pick<Goal, 'status' | 'direction'>) {
  if (g.status === 'achieved') return 'Reached';
  if (g.status === 'on_track') return 'On track';
  if (g.status === 'at_risk') return g.direction === 'at_most' ? 'Near limit' : 'At risk';
  return g.direction === 'at_most' ? 'Over limit' : 'Off track';
}
