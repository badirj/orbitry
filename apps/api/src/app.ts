import { AppError, hasScope, type Actor, type Core, type SessionInfo } from '@orbitry/core';
import { handleMcpRequest } from '@orbitry/mcp';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { cors } from 'hono/cors';
import { z, ZodError } from 'zod';

export const SESSION_COOKIE = 'orb_session';

type Vars = { actor: Actor; session: SessionInfo | null };
type Env = { Variables: Vars };

export interface AppOptions {
  /** Origins allowed to call the API with credentials (the dashboard). */
  corsOrigins?: string[];
  secureCookies?: boolean;
}

function bearer(c: Context): string | null {
  const h = c.req.header('authorization');
  return h?.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : null;
}

export function createApp(core: Core, opts: AppOptions = {}) {
  const app = new Hono<Env>();

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status as 400);
    }
    if (err instanceof ZodError) {
      return c.json({ error: { code: 'bad_request', message: 'Invalid input', details: z.treeifyError(err) } }, 400);
    }
    if (err instanceof SyntaxError) {
      return c.json({ error: { code: 'bad_request', message: 'Invalid JSON body' } }, 400);
    }
    core.ctx.logger.error('unhandled error', { error: (err as Error).stack ?? String(err) });
    return c.json({ error: { code: 'internal', message: 'Internal server error' } }, 500);
  });

  if (opts.corsOrigins?.length) {
    app.use('/v1/*', cors({ origin: opts.corsOrigins, credentials: true }));
  }

  app.get('/health', (c) => c.json({ ok: true }));

  // ---------- Public: auth ----------
  const setSession = (c: Context, token: string, expiresAt: Date) =>
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: opts.secureCookies ?? false,
      path: '/',
      expires: expiresAt,
    });

  app.post('/v1/auth/signup', async (c) => {
    const res = await core.auth.signup(await c.req.json());
    setSession(c, res.token, res.expiresAt);
    return c.json({ userId: res.userId, workspaceId: res.workspaceId }, 201);
  });

  app.post('/v1/auth/login', async (c) => {
    const res = await core.auth.login(await c.req.json());
    setSession(c, res.token, res.expiresAt);
    return c.json({ userId: res.userId });
  });

  app.post('/v1/auth/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await core.auth.logout(token);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  // ---------- Public: inbound webhooks ----------
  app.post('/webhooks/:connectionId', async (c) => {
    const headers: Record<string, string> = {};
    c.req.raw.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
    const res = await core.webhooks.handle(c.req.param('connectionId'), headers, await c.req.text());
    return c.json(res);
  });

  // ---------- MCP (API key only) ----------
  app.all('/mcp', async (c) => {
    const token = bearer(c);
    const actor = token ? await core.apiKeys.authenticate(token) : null;
    if (!actor) {
      return c.json({ error: { code: 'unauthorized', message: 'Send an Orbitry API key as a Bearer token' } }, 401, {
        'WWW-Authenticate': 'Bearer realm="orbitry"',
      });
    }
    return handleMcpRequest(core, actor, c.req.raw);
  });

  // ---------- Authenticated API ----------
  const api = new Hono<Env>();

  api.use('*', async (c, next) => {
    const token = bearer(c);
    if (token) {
      const actor = await core.apiKeys.authenticate(token);
      if (!actor) throw new AppError('unauthorized', 'Invalid or expired API key');
      c.set('actor', actor);
      c.set('session', null);
      return next();
    }
    const cookie = getCookie(c, SESSION_COOKIE);
    const session = cookie ? await core.auth.resolveSession(cookie, c.req.header('x-workspace-id')) : null;
    if (!session) throw new AppError('unauthorized', 'Sign in or send an API key');
    c.set('actor', session.actor);
    c.set('session', session);
    return next();
  });

  api.get('/me', (c) => {
    const actor = c.get('actor');
    const session = c.get('session');
    return c.json({
      actor: actor.type === 'api_key' ? { type: 'api_key', keyId: actor.keyId, scopes: actor.scopes, appIds: actor.appIds } : actor,
      workspaceId: actor.workspaceId,
      user: session?.user ?? null,
      workspaces: session?.workspaces ?? null,
      canWrite: hasScope(actor, 'apps:write'),
    });
  });

  // Apps
  api.get('/apps', async (c) => c.json({ data: await core.apps.list(c.get('actor')) }));
  api.post('/apps', async (c) => c.json(await core.apps.create(c.get('actor'), await c.req.json()), 201));
  api.get('/apps/:id', async (c) => c.json(await core.apps.get(c.get('actor'), c.req.param('id'))));
  api.patch('/apps/:id', async (c) => c.json(await core.apps.update(c.get('actor'), c.req.param('id'), await c.req.json())));
  api.delete('/apps/:id', async (c) => {
    await core.apps.remove(c.get('actor'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.get('/apps/:id/overview', async (c) => {
    const days = z.coerce.number().int().min(1).max(365).default(7).parse(c.req.query('days'));
    return c.json(await core.metrics.overview(c.get('actor'), c.req.param('id'), days));
  });

  // Metrics
  const list = (v: string | undefined) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);
  api.get('/metrics', async (c) => {
    const q = c.req.query();
    const rows = await core.metrics.query(c.get('actor'), {
      metrics: list(q.metrics) ?? [],
      from: q.from ?? '',
      to: q.to ?? '',
      appIds: list(q.appIds),
      groupBy: (list(q.groupBy) ?? []) as never,
      filters: { platform: list(q.platform), country: list(q.country), source: list(q.source) },
    });
    return c.json({ data: rows });
  });
  api.post('/metrics/query', async (c) => c.json({ data: await core.metrics.query(c.get('actor'), await c.req.json()) }));
  api.get('/metrics/catalog', (c) => c.json({ data: core.metrics.catalog() }));

  // Campaigns
  api.get('/campaigns', async (c) => {
    const q = c.req.query();
    return c.json(
      await core.campaigns.list(c.get('actor'), {
        appId: q.appId,
        provider: q.provider,
        status: list(q.status) as never,
        days: q.days ? Number(q.days) : undefined,
      }),
    );
  });

  // Connectors & connections
  api.get('/connectors', (c) => c.json({ data: core.connections.catalog() }));
  api.get('/connections', async (c) => c.json({ data: await core.connections.list(c.get('actor')) }));
  api.post('/connections', async (c) => c.json(await core.connections.create(c.get('actor'), await c.req.json()), 201));
  api.get('/connections/:id', async (c) => c.json(await core.connections.get(c.get('actor'), c.req.param('id'))));
  api.delete('/connections/:id', async (c) => {
    await core.connections.remove(c.get('actor'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.post('/connections/:id/sync', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { from?: string; to?: string };
    const range = body.from && body.to ? { from: body.from, to: body.to } : undefined;
    return c.json(await core.sync.run(c.get('actor'), c.req.param('id'), range));
  });

  // API keys (dashboard users only)
  api.get('/api-keys', async (c) => c.json({ data: await core.apiKeys.list(c.get('actor')) }));
  api.post('/api-keys', async (c) => c.json(await core.apiKeys.create(c.get('actor'), await c.req.json()), 201));
  api.delete('/api-keys/:id', async (c) => {
    await core.apiKeys.revoke(c.get('actor'), c.req.param('id'));
    return c.body(null, 204);
  });

  // Audit log
  api.get('/audit-log', async (c) => {
    const limit = z.coerce.number().int().default(50).parse(c.req.query('limit'));
    return c.json({ data: await core.audit.list(c.get('actor'), limit) });
  });

  app.route('/v1', api);
  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Route not found' } }, 404));
  return app;
}
