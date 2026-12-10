#!/usr/bin/env -S npx tsx
/**
 * Local stdio MCP server for self-hosters: talks to the database directly.
 *
 *   ORBITRY_API_KEY=orb_... DATABASE_URL=postgres://... ORBITRY_SECRET_KEY=... npx orbitry-mcp
 *
 * If you run the hosted API, prefer the remote endpoint (`<ORBITRY_PUBLIC_URL>/mcp`) instead.
 */
import { aiFromEnv, createCore, silentLogger } from '@orbitry/core';
import { createDb } from '@orbitry/db';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './server';

const apiKey = process.env.ORBITRY_API_KEY;
const secretKey = process.env.ORBITRY_SECRET_KEY;
if (!apiKey || !secretKey) {
  console.error('Set ORBITRY_API_KEY and ORBITRY_SECRET_KEY (and DATABASE_URL for Postgres).');
  process.exit(1);
}

const handle = createDb({ url: process.env.DATABASE_URL || undefined });
await handle.migrate();
// stdout is the protocol channel: keep logs off it.
const core = createCore({ db: handle.db, secretKey, logger: silentLogger, ai: aiFromEnv() });
const actor = await core.apiKeys.authenticate(apiKey);
if (!actor) {
  console.error('Invalid, revoked or expired ORBITRY_API_KEY');
  process.exit(1);
}

const server = createMcpServer(core, actor);
await server.connect(new StdioServerTransport());
console.error(`[orbitry] MCP stdio server ready for workspace ${actor.workspaceId}`);
