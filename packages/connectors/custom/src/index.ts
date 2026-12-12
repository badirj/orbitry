import { createHash } from 'node:crypto';
import {
  ConnectorAuthError,
  ConnectorError,
  defineConnector,
  isMetricName,
  parseDelimited,
  safeEqual,
  toNumber,
  type MetricPoint,
  type Platform,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  token: z.string().min(24).describe('A long random secret. Send it as "Authorization: Bearer <token>" when you push data'),
});

const configSchema = z.object({
  source: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_.:-]*$/, 'Lower case letters, digits, dots, dashes')
    .default('custom')
    .describe('Label for where the numbers come from, e.g. ironsource or moloco. Rows can override it'),
});

const MAX_ROWS = 50_000;
const PLATFORMS = new Set<Platform>(['ios', 'android', 'web', 'other', 'all']);

const rowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
  metric: z.string(),
  value: z.union([z.number(), z.string()]),
  platform: z.string().optional(),
  country: z.string().optional(),
  source: z.string().optional(),
  campaign: z.string().optional(),
  mode: z.enum(['set', 'increment']).optional(),
});
type Row = z.infer<typeof rowSchema>;

function toPoint(r: Row, source: string, line: number): MetricPoint {
  if (!isMetricName(r.metric)) throw new ConnectorError(`Row ${line}: unknown metric "${r.metric}". Use one of Orbitry's metric names, e.g. revenue, spend, installs, ad_revenue.`, 400);
  const value = typeof r.value === 'number' ? r.value : toNumber(r.value);
  if (!Number.isFinite(value)) throw new ConnectorError(`Row ${line}: value is not a number`, 400);
  const platform = (r.platform ?? 'all').toLowerCase() as Platform;
  return {
    date: r.date,
    metric: r.metric,
    value,
    mode: r.mode ?? 'set',
    platform: PLATFORMS.has(platform) ? platform : 'other',
    country: (r.country || 'ZZ').toUpperCase().slice(0, 2),
    source: r.source || source,
    campaignId: r.campaign ?? '',
  };
}

/**
 * Accepts JSON `{ "rows": [...] }` (or a bare array), or CSV. CSV can be long
 * (date,metric,value[,platform,country,source,campaign]) or wide (date,revenue,installs,...).
 * Exported for tests.
 */
export function parsePayload(body: string, source: string): MetricPoint[] {
  const text = body.replace(/^﻿/, '').trim();
  if (!text) return [];
  let rows: Row[];
  if (text.startsWith('{') || text.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ConnectorError('The body is not valid JSON', 400);
    }
    const list = Array.isArray(parsed) ? parsed : (parsed as { rows?: unknown }).rows;
    if (!Array.isArray(list)) throw new ConnectorError('Send { "rows": [ { "date", "metric", "value" } ] }', 400);
    rows = list.map((r, i) => {
      const res = rowSchema.safeParse(r);
      if (!res.success) throw new ConnectorError(`Row ${i + 1}: ${res.error.issues[0]?.message ?? 'invalid'}`, 400);
      return res.data;
    });
  } else {
    const delimiter = text.split('\n')[0]!.includes(';') && !text.split('\n')[0]!.includes(',') ? ';' : ',';
    const table = parseDelimited(text, delimiter).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim().toLowerCase(), v.trim()])));
    const cols = Object.keys(table[0] ?? {});
    if (!cols.includes('date')) throw new ConnectorError('The CSV needs a "date" column (YYYY-MM-DD)', 400);
    if (cols.includes('metric') && cols.includes('value')) {
      rows = table.map((r) => r as unknown as Row);
    } else {
      const metricCols = cols.filter(isMetricName);
      if (!metricCols.length) throw new ConnectorError('No metric columns found. Use columns like date,revenue,installs or date,metric,value', 400);
      rows = table.flatMap((r) =>
        metricCols.filter((m) => r[m] !== '' && r[m] !== undefined).map((m) => ({ date: r.date!, metric: m, value: r[m]!, platform: r.platform, country: r.country, source: r.source, campaign: r.campaign })),
      );
    }
  }
  if (rows.length > MAX_ROWS) throw new ConnectorError(`At most ${MAX_ROWS} rows per request`, 400);
  return rows.map((r, i) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? '')) throw new ConnectorError(`Row ${i + 1}: date must be YYYY-MM-DD`, 400);
    return toPoint(r, source, i + 1);
  });
}

export const custom = defineConnector({
  id: 'custom',
  category: 'other',
  name: 'Custom source',
  description: 'Push any metric from any tool: a webhook that takes JSON or CSV, or a CSV upload from the app page.',
  capabilities: ['webhooks'],
  scope: 'app',
  credentialsSchema,
  configSchema,

  async handleWebhook({ credentials, config, request }) {
    const token = (request.headers['authorization'] ?? '').replace(/^Bearer\s+/i, '');
    if (!safeEqual(token, credentials.token)) throw new ConnectorAuthError();
    const metrics = parsePayload(request.rawBody, config.source);
    if (!metrics.length) return [];
    return [
      {
        // The same body sent twice is recorded once.
        externalId: createHash('sha256').update(request.rawBody).digest('hex'),
        type: 'push',
        occurredAt: new Date(),
        payload: { rows: metrics.length },
        metrics,
      },
    ];
  },
});

export default custom;
