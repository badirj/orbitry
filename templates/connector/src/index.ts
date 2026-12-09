import { ConnectorAuthError, defineConnector, eachDay, type MetricPoint } from '@orbitry/connector-sdk';
import { z } from 'zod';

/**
 * __NAME__ connector. Start here:
 * 1. Describe secrets in credentialsSchema and plain settings in configSchema.
 * 2. Make testConnection fail fast with a readable message.
 * 3. Map the API's numbers to Orbitry metrics in sync() (see METRICS in @orbitry/connector-sdk).
 * Run `npx vitest run` in this folder: the conformance test checks the contract.
 */
export const connector = defineConnector({
  id: '__ID__',
  name: '__NAME__',
  description: 'Daily active and new users from __NAME__.',
  category: 'analytics',
  author: '__AUTHOR__',
  version: '0.1.0',
  capabilities: ['read:metrics'],
  scope: 'app',
  credentialsSchema: z.object({
    apiKey: z.string().min(10).describe('__NAME__ API key (read-only is enough)'),
  }),
  configSchema: z.object({
    projectId: z.string().min(1).describe('Project id shown in __NAME__ settings'),
  }),
  lookbackDays: 3,

  async testConnection({ credentials, config, fetch }) {
    const res = await fetch(`https://api.example.com/v1/projects/${encodeURIComponent(config.projectId)}`, {
      headers: { authorization: `Bearer ${credentials.apiKey}` },
    });
    if (res.status === 401 || res.status === 403) throw new ConnectorAuthError('__NAME__ rejected the API key');
    if (!res.ok) throw new Error(`__NAME__ returned ${res.status}`);
  },

  async sync({ credentials, config, range, fetch, signal }) {
    const url = `https://api.example.com/v1/projects/${encodeURIComponent(config.projectId)}/daily?from=${range.from}&to=${range.to}`;
    const res = await fetch(url, { headers: { authorization: `Bearer ${credentials.apiKey}` }, signal });
    if (res.status === 401) throw new ConnectorAuthError('__NAME__ rejected the API key');
    if (!res.ok) throw new Error(`__NAME__ returned ${res.status}`);
    const body = (await res.json()) as { days: { date: string; active: number; new: number }[] };
    const byDay = new Map(body.days.map((d) => [d.date, d]));
    const metrics: MetricPoint[] = [];
    for (const date of eachDay(range)) {
      const d = byDay.get(date);
      if (!d) continue;
      metrics.push({ date, metric: 'active_users', value: d.active, mode: 'set', platform: 'all' });
      metrics.push({ date, metric: 'new_users', value: d.new, mode: 'set', platform: 'all' });
    }
    return { metrics };
  },
});

export default connector;
