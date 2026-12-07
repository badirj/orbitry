import type { Actor, Core } from '@orbitry/core';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createMcpServer } from './server';

/**
 * Stateless Streamable HTTP: a fresh server + transport per request, bound to the caller's
 * API key. Works in any runtime with web-standard Request/Response.
 */
export async function handleMcpRequest(core: Core, actor: Actor, request: Request): Promise<Response> {
  const server = createMcpServer(core, actor);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    // JSON responses are fully materialized, so the server can be closed right away.
    void server.close();
  }
}
