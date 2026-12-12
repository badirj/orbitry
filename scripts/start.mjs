#!/usr/bin/env node
/**
 * One-container start for hosts like Railway: the API (with the scheduler) on an internal port,
 * and the dashboard on $PORT. The dashboard proxies /api/* to the API, so one public domain
 * serves the dashboard, the REST API, webhooks (/api/webhooks/...) and MCP (/api/mcp).
 * If either process stops, the other is stopped too so the platform restarts the container.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Run from the repository root wherever this is started, with the installed binaries (no npx downloads).
const root = fileURLToPath(new URL('..', import.meta.url));
const bin = (p) => fileURLToPath(new URL(`../node_modules/${p}`, import.meta.url));

const publicPort = process.env.PORT || '3000';
// The dashboard's proxy target is fixed when it is built (next.config.ts: ORBITRY_API_URL, default
// http://localhost:4000), so the API always runs on 4000 here.
const apiPort = '4000';
if (publicPort === apiPort) {
  console.error('[orbitry] PORT 4000 is taken by the internal API: give the dashboard another PORT.');
  process.exit(1);
}

const children = [
  spawn(process.execPath, [bin('tsx/dist/cli.mjs'), 'apps/api/src/server.ts'], { cwd: root, stdio: 'inherit', env: { ...process.env, PORT: apiPort } }),
  spawn(process.execPath, [bin('next/dist/bin/next'), 'start', 'apps/web', '-p', publicPort, '-H', '0.0.0.0'], {
    cwd: root,
    stdio: 'inherit',
  }),
];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 8000).unref();
}
for (const c of children) c.on('exit', (code) => stop(code ?? 1));
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));
