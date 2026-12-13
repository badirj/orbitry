import { AppError, hasScope, PLANS, type Actor, type Core, type SessionInfo } from '@orbitry/core';
import { handleMcpRequest } from '@orbitry/mcp';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { z, ZodError } from 'zod';

export const SESSION_COOKIE = 'orb_session';
/**
 * Cookie-authenticated writes must carry this header. Browsers cannot add custom headers to
 * cross-site requests without a CORS preflight, which the API does not grant: a CSRF guard on
 * top of SameSite=Lax. API-key requests (Authorization header) are not affected.
 */
export const CLIENT_HEADER = 'x-orbitry-client';
const MAX_BODY = 1024 * 1024;

/** Fixed-window limiter for login attempts, per email and per client IP. */
function createLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string) => {
    const now = Date.now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    const h = hits.get(key);
    if (!h || h.reset < now) {
      hits.set(key, { n: 1, reset: now + windowMs });
      return true;
    }
    h.n++;
    return h.n <= max;
  };
}

type Vars = { actor: Actor; session: SessionInfo | null };
type Env = { Variables: Vars };

export interface AppOptions {
  /** Origins allowed to call the API with credentials (the dashboard). */
  corsOrigins?: string[];
  secureCookies?: boolean;
}

function requireAdminUser(actor: Actor) {
  if (actor.type !== 'user' || actor.role === 'member') throw new AppError('forbidden', 'Only owners and admins can do this');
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

  app.use('*', secureHeaders({ crossOriginResourcePolicy: 'same-site' }));
  const smallBodies = bodyLimit({
    maxSize: MAX_BODY,
    onError: (c) => c.json({ error: { code: 'payload_too_large', message: 'Request body is larger than 1 MB' } }, 413),
  });
  const uploads = bodyLimit({
    maxSize: core.ctx.maxUploadBytes + 64 * 1024,
    onError: (c) => c.json({ error: { code: 'payload_too_large', message: 'File is too large' } }, 413),
  });
  // Media uploads get their own (larger) limit; everything else stays small.
  app.use('*', (c, next) => (c.req.method === 'POST' && (c.req.path === '/v1/assets' || /^\/v1\/connections\/[^/]+\/import$/.test(c.req.path)) ? uploads(c, next) : smallBodies(c, next)));
  // CSRF guard for cookie sessions (see CLIENT_HEADER).
  app.use('/v1/*', async (c, next) => {
    const safe = c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS';
    if (!safe && !bearer(c) && !c.req.header(CLIENT_HEADER)) {
      return c.json({ error: { code: 'forbidden', message: `Missing ${CLIENT_HEADER} header` } }, 403);
    }
    return next();
  });
  const loginLimiter = createLimiter(10, 15 * 60_000);
  const clientIp = (c: Context) =>
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress ??
    'unknown';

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
    const body = (await c.req.json()) as { email?: unknown };
    const email = typeof body.email === 'string' ? body.email.toLowerCase() : '';
    if (!loginLimiter(`ip:${clientIp(c)}`) || !loginLimiter(`email:${email}`)) {
      return c.json({ error: { code: 'rate_limited', message: 'Too many sign-in attempts. Try again in 15 minutes.' } }, 429);
    }
    const res = await core.auth.login(body);
    setSession(c, res.token, res.expiresAt);
    return c.json({ userId: res.userId });
  });

  app.get('/v1/auth/options', (c) =>
    c.json({ demoLogin: core.ctx.demoLogin, google: Boolean(core.ctx.google), signup: core.ctx.allowSignup, cloud: core.ctx.cloud, billing: Boolean(core.ctx.billing) }),
  );

  // Public: the plans of the hosted service, for the pricing page.
  app.get('/v1/plans', (c) => c.json({ data: PLANS, cloud: core.ctx.cloud }));

  // "Continue with Google": out to Google with a state cookie, back through the callback.
  const OAUTH_STATE = 'orbitry_oauth_state';
  app.get('/auth/google', (c) => {
    if (!core.ctx.google) return c.redirect(`${core.ctx.appUrl}/login?error=google_off`);
    const state = crypto.randomUUID();
    setCookie(c, OAUTH_STATE, state, { httpOnly: true, sameSite: 'Lax', secure: opts.secureCookies ?? false, path: '/', maxAge: 600 });
    return c.redirect(core.auth.googleAuthUrl(state));
  });
  app.get('/auth/google/callback', async (c) => {
    const back = (error: string) => c.redirect(`${core.ctx.appUrl}/login?error=${encodeURIComponent(error)}`);
    const state = getCookie(c, OAUTH_STATE);
    deleteCookie(c, OAUTH_STATE, { path: '/' });
    if (c.req.query('error')) return back('Google sign-in was cancelled');
    const code = c.req.query('code');
    if (!code || !state || state !== c.req.query('state')) return back('The sign-in took too long or came from another tab. Try again.');
    if (!loginLimiter(`ip:${clientIp(c)}`)) return back('Too many sign-in attempts. Try again in 15 minutes.');
    try {
      const res = await core.auth.googleCallback(code);
      setSession(c, res.token, res.expiresAt);
      return c.redirect(`${core.ctx.appUrl}${res.created ? '/welcome' : '/'}`);
    } catch (e) {
      return back(e instanceof AppError ? e.message : 'Google sign-in failed');
    }
  });

  app.post('/v1/auth/forgot', async (c) => {
    const body = (await c.req.json()) as { email?: unknown };
    const email = typeof body.email === 'string' ? body.email.toLowerCase() : '';
    if (!loginLimiter(`ip:${clientIp(c)}`) || !loginLimiter(`reset:${email}`)) {
      return c.json({ error: { code: 'rate_limited', message: 'Too many attempts. Try again in 15 minutes.' } }, 429);
    }
    return c.json(await core.auth.requestPasswordReset(body));
  });
  app.post('/v1/auth/reset', async (c) => {
    if (!loginLimiter(`ip:${clientIp(c)}`)) return c.json({ error: { code: 'rate_limited', message: 'Too many attempts. Try again later.' } }, 429);
    const res = await core.auth.resetPassword(await c.req.json());
    setSession(c, res.token, res.expiresAt);
    return c.json({ userId: res.userId });
  });

  app.post('/v1/auth/verify', async (c) => {
    if (!loginLimiter(`ip:${clientIp(c)}`)) return c.json({ error: { code: 'rate_limited', message: 'Too many attempts. Try again later.' } }, 429);
    return c.json(await core.auth.verifyEmail(await c.req.json()));
  });

  // Stripe subscription events (signed; the raw body is needed for the signature).
  app.post('/billing/stripe', async (c) => c.json(await core.billing.handleWebhook(await c.req.text(), c.req.header('stripe-signature'))));
  app.post('/v1/auth/demo', async (c) => {
    if (!core.ctx.demoLogin) return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404);
    const res = await core.auth.demo();
    setSession(c, res.token, res.expiresAt);
    return c.json({ userId: res.userId });
  });

  app.post('/v1/auth/accept-invite', async (c) => {
    if (!loginLimiter(`ip:${clientIp(c)}`)) {
      return c.json({ error: { code: 'rate_limited', message: 'Too many attempts. Try again later.' } }, 429);
    }
    const res = await core.members.accept(await c.req.json());
    const session = await core.auth.createSession(res.userId);
    setSession(c, session.token, session.expiresAt);
    return c.json(res);
  });

  app.post('/v1/auth/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await core.auth.logout(token);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  // ---------- Public: MMP-lite (in-app SDK, links, SKAdNetwork) ----------
  const sdkLimiter = createLimiter(120, 60_000);
  // Generous: carrier NAT puts many phones behind one IP. Caps junk rows, not real traffic.
  const publicLimiter = createLimiter(300, 60_000);
  app.use('/sdk/*', cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'], allowHeaders: ['content-type'] }));
  app.post('/sdk/v1/install', async (c) => {
    if (!sdkLimiter(clientIp(c))) return c.json({ error: { code: 'rate_limited', message: 'Too many requests' } }, 429);
    return c.json(await core.attribution.recordInstall(await c.req.json()));
  });
  app.post('/sdk/v1/open', async (c) => {
    if (!sdkLimiter(clientIp(c))) return c.json({ error: { code: 'rate_limited', message: 'Too many requests' } }, 429);
    const body = z.object({ ingestKey: z.string(), slug: z.string().max(60), platform: z.enum(['ios', 'android']) }).parse(await c.req.json());
    return c.json(await core.attribution.resolve(body.ingestKey, body.slug, body.platform));
  });
  // Behind the dashboard proxy the trailing slash is dropped, so both spellings are served.
  app.on('POST', ['/.well-known/skadnetwork/report-attribution/', '/.well-known/skadnetwork/report-attribution'], async (c) => {
    // Apple retries anything but 200 for days: acknowledge even what we cannot use.
    if (!publicLimiter(`skan:${clientIp(c)}`)) return c.body(null, 429);
    const body = await c.req.json().catch(() => null);
    if (body && typeof body === 'object') await core.attribution.recordSkanPostback(body as Record<string, unknown>);
    return c.body(null, 200);
  });
  app.get('/.well-known/apple-app-site-association', async (c) => c.json(await core.attribution.appleAppSiteAssociation()));
  app.get('/.well-known/assetlinks.json', async (c) => c.json(await core.attribution.assetLinks()));
  app.get('/l/:slug', async (c) => {
    if (!publicLimiter(`link:${clientIp(c)}`)) return c.text('Too many requests', 429);
    const to = await core.attribution.click(c.req.param('slug'), c.req.header('user-agent') ?? '');
    if (!to) return c.text('Link not found', 404);
    c.header('cache-control', 'no-store');
    return c.redirect(to, 302);
  });

  // ---------- Public: signed media URLs (platforms like Instagram pull media from here) ----------
  app.get('/media/:file', async (c) => {
    const id = c.req.param('file').replace(/\.[a-z0-9]+$/i, '');
    const res = await core.content.serveSigned(id, Number(c.req.query('exp')), c.req.query('sig') ?? '');
    if (!res) return c.json({ error: { code: 'not_found', message: 'Not found or link expired' } }, 404);
    return c.body(res.bytes as unknown as ArrayBuffer, 200, {
      'content-type': res.mimeType,
      'content-length': String(res.bytes.length),
      'cache-control': 'private, max-age=3600',
      'cross-origin-resource-policy': 'cross-origin',
    });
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
    // Note who is calling (initialize) and which tools they use, for the Agents page.
    let request = c.req.raw;
    if (request.method === 'POST') {
      const body = await request.text();
      request = new Request(request.url, { method: 'POST', headers: request.headers, body });
      try {
        const msgs = ([] as { method?: string; params?: { name?: string; clientInfo?: { name?: string; version?: string } } }[]).concat(JSON.parse(body));
        for (const m of msgs) {
          if (m.method === 'initialize' && m.params?.clientInfo?.name) {
            await core.apiKeys.recordMcp(actor.keyId, { client: [m.params.clientInfo.name, m.params.clientInfo.version].filter(Boolean).join(' ') });
          } else if (m.method === 'tools/call' && m.params?.name) {
            await core.apiKeys.recordMcp(actor.keyId, { tool: m.params.name });
          }
        }
      } catch {
        // Not JSON: the MCP transport answers with its own error.
      }
    }
    return handleMcpRequest(core, actor, request);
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

  // Idempotency-Key on writes: safe retries for API clients and agents (same key, same answer).
  api.use('*', async (c, next) => {
    const key = c.req.header('idempotency-key');
    if (!key || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method)) return next();
    const raw = Buffer.from(await c.req.arrayBuffer()).toString('base64');
    const started = await core.idempotency.begin(c.get('actor'), key, { method: c.req.method, path: c.req.path, body: raw });
    if (started.kind === 'replay') {
      c.header('idempotent-replayed', 'true');
      return started.body ? c.body(started.body, started.status as 200, { 'content-type': 'application/json' }) : c.body(null, started.status as 204);
    }
    try {
      await next();
    } finally {
      const status = c.res?.status ?? 500;
      const body = c.res && status !== 204 ? await c.res.clone().text() : '';
      await core.idempotency.finish(started.id, c.error ? 500 : status, body);
    }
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

  // Account (people only, not API keys)
  const userOf = (c: Context) => {
    const actor = c.get('actor');
    const token = getCookie(c, SESSION_COOKIE);
    if (actor.type !== 'user' || !token) throw new AppError('forbidden', 'Sign in to change your account');
    return { actor, token };
  };
  api.patch('/me', async (c) => c.json(await core.auth.updateProfile(userOf(c).actor.userId, await c.req.json())));
  api.post('/me/password', async (c) => {
    const { actor, token } = userOf(c);
    await core.auth.changePassword(actor.userId, token, await c.req.json());
    return c.body(null, 204);
  });
  api.post('/me/verify-email', async (c) => {
    const { actor } = userOf(c);
    if (!loginLimiter(`verify:${actor.userId}`)) return c.json({ error: { code: 'rate_limited', message: 'We just sent one. Try again in 15 minutes.' } }, 429);
    return c.json(await core.auth.resendVerification(actor.userId));
  });
  api.post('/me/sign-out-others', async (c) => {
    const { actor, token } = userOf(c);
    await core.auth.revokeOtherSessions(actor.userId, token);
    return c.body(null, 204);
  });
  api.patch('/workspace', async (c) => c.json(await core.auth.renameWorkspace(c.get('actor'), await c.req.json())));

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
  api.patch('/connections/:id', async (c) =>
    c.json(await core.connections.update(c.get('actor'), c.req.param('id'), await c.req.json())),
  );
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

  // Action requests (approval queue)
  api.get('/actions', async (c) => {
    const status = list(c.req.query('status'));
    return c.json({ data: await core.actions.list(c.get('actor'), { status: status as never }) });
  });
  api.post('/actions', async (c) => c.json(await core.actions.propose(c.get('actor'), await c.req.json()), 201));
  api.get('/actions/:id', async (c) => c.json(await core.actions.get(c.get('actor'), c.req.param('id'))));
  const note = async (c: Context) => ((await c.req.json().catch(() => ({}))) as { note?: string }).note;
  api.post('/actions/:id/approve', async (c) => c.json(await core.actions.approve(c.get('actor'), c.req.param('id'), await note(c))));
  api.post('/actions/:id/reject', async (c) => c.json(await core.actions.reject(c.get('actor'), c.req.param('id'), await note(c))));
  api.post('/actions/:id/cancel', async (c) => c.json(await core.actions.cancel(c.get('actor'), c.req.param('id'))));

  // Content studio
  api.post('/assets', async (c) => {
    const form = await c.req.parseBody();
    const file = form.file;
    if (!(file instanceof File)) throw new AppError('bad_request', 'Send the file as multipart field "file"');
    const appId = typeof form.appId === 'string' && form.appId ? form.appId : null;
    const asset = await core.content.upload(c.get('actor'), { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), appId });
    return c.json(asset, 201);
  });
  api.get('/assets', async (c) => c.json({ data: await core.content.listAssets(c.get('actor'), c.req.query('appId')) }));
  api.delete('/assets/:id', async (c) => {
    await core.content.removeAsset(c.get('actor'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.get('/posts', async (c) =>
    c.json({ data: await core.content.listPosts(c.get('actor'), { appId: c.req.query('appId'), status: list(c.req.query('status')) }) }),
  );
  api.post('/posts', async (c) => c.json(await core.content.createPost(c.get('actor'), await c.req.json()), 201));
  api.get('/posts/:id', async (c) => c.json(await core.content.getPost(c.get('actor'), c.req.param('id'))));
  api.patch('/posts/:id', async (c) => c.json(await core.content.updatePost(c.get('actor'), c.req.param('id'), await c.req.json())));
  api.delete('/posts/:id', async (c) => {
    await core.content.removePost(c.get('actor'), c.req.param('id'));
    return c.body(null, 204);
  });
  /** Shortcut for POST /v1/actions { kind: 'content.publish' }. */
  api.post('/posts/:id/publish', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { scheduledAt?: string; reason?: string };
    return c.json(
      await core.actions.propose(c.get('actor'), {
        kind: 'content.publish',
        params: { postId: c.req.param('id'), scheduledAt: body.scheduledAt },
        reason: body.reason,
      }),
      201,
    );
  });

  // Attribution: links, SDK setup, installs
  api.get('/links', async (c) => c.json({ data: await core.attribution.listLinks(c.get('actor'), c.req.query('appId')) }));
  api.post('/links', async (c) => c.json(await core.attribution.createLink(c.get('actor'), await c.req.json()), 201));
  api.delete('/links/:id', async (c) => {
    await core.attribution.removeLink(c.get('actor'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.get('/apps/:id/sdk', async (c) => c.json(await core.attribution.sdkConfig(c.get('actor'), c.req.param('id'))));
  api.post('/apps/:id/sdk/rotate', async (c) => c.json(await core.attribution.sdkConfig(c.get('actor'), c.req.param('id'), true)));
  api.get('/apps/:id/installs', async (c) => c.json({ data: await core.attribution.installs(c.get('actor'), c.req.param('id')) }));

  // Home and calendar
  api.post('/connections/:id/import', async (c) =>
    c.json(await core.webhooks.importFile(c.get('actor'), c.req.param('id'), await c.req.text())),
  );
  api.get('/setup', async (c) => c.json(await core.setup.status(c.get('actor'))));
  api.get('/billing', async (c) => c.json(await core.billing.overview(c.get('actor'))));
  api.post('/billing/checkout', async (c) => c.json(await core.billing.checkout(c.get('actor'), await c.req.json())));
  api.post('/billing/portal', async (c) => c.json(await core.billing.portal(c.get('actor'))));
  api.get('/moves', async (c) =>
    c.json(await core.moves.list(c.get('actor'), { days: c.req.query('days') ? Number(c.req.query('days')) : undefined, limit: c.req.query('limit') ? Number(c.req.query('limit')) : undefined })),
  );
  api.get('/home', async (c) => {
    const days = Math.min(90, Math.max(7, Number(c.req.query('days')) || 14));
    return c.json(await core.home.summary(c.get('actor'), days, c.req.query('appId') || undefined));
  });
  api.get('/calendar', async (c) =>
    c.json(await core.calendar.view(c.get('actor'), { from: c.req.query('from') ?? '', to: c.req.query('to') ?? '', appId: c.req.query('appId') })),
  );
  api.get('/calendar/posting', async (c) => c.json(await core.calendar.getPosting(c.get('actor'))));
  api.put('/calendar/posting', async (c) => c.json(await core.calendar.setPosting(c.get('actor'), await c.req.json())));
  api.post('/posts/:id/queue', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { reason?: string };
    return c.json(await core.calendar.queue(c.get('actor'), c.req.param('id'), body.reason), 202);
  });
  api.post('/posts/:id/move', async (c) => {
    const body = z.object({ at: z.string() }).parse(await c.req.json());
    return c.json(await core.calendar.move(c.get('actor'), c.req.param('id'), body.at));
  });

  // Post analytics and the comments inbox
  api.get('/insights/posts', async (c) => {
    const q = c.req.query();
    return c.json(
      await core.engagement.topPosts(c.get('actor'), {
        appId: q.appId,
        days: q.days ? Number(q.days) : undefined,
        sort: q.sort as never,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
    );
  });
  api.post('/posts/:id/refresh', async (c) => c.json(await core.engagement.refreshPost(c.get('actor'), c.req.param('id'))));
  api.get('/comments', async (c) => {
    const q = c.req.query();
    return c.json(
      await core.engagement.listComments(c.get('actor'), {
        status: q.status as never,
        appId: q.appId,
        postId: q.postId,
        provider: q.provider,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
    );
  });
  api.post('/comments/:id/reply', async (c) => {
    const body = z.object({ text: z.string() }).parse(await c.req.json());
    return c.json(await core.actions.propose(c.get('actor'), { kind: 'comment.reply', params: { commentId: c.req.param('id'), text: body.text } }), 201);
  });
  api.post('/comments/:id/done', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { done?: boolean };
    return c.json(await core.engagement.setDone(c.get('actor'), c.req.param('id'), body.done !== false));
  });

  // Ads inside a campaign, and pausing one ad (through the action guardrails)
  api.get('/campaigns/:id/ads', async (c) =>
    c.json(await core.campaigns.ads(c.get('actor'), c.req.param('id'), { days: c.req.query('days') ? Number(c.req.query('days')) : undefined })),
  );
  api.post('/campaigns/:id/ads/:adId/:op{pause|resume}', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { adName?: string };
    const kind = c.req.param('op') === 'pause' ? 'ad.pause' : 'ad.resume';
    return c.json(await core.actions.propose(c.get('actor'), { kind, params: { campaignId: c.req.param('id'), adId: c.req.param('adId'), adName: body.adName } }), 201);
  });

  // Competitor intelligence: public ads from Meta and TikTok ad libraries
  api.get('/intel/lookup', async (c) =>
    c.json(await core.competitors.lookup(c.get('actor'), { q: c.req.query('q') ?? '', country: c.req.query('country') })),
  );
  api.get('/intel/play-lookup', async (c) =>
    c.json(await core.competitors.playLookup(c.get('actor'), { q: c.req.query('q') ?? '', country: c.req.query('country') })),
  );
  api.get('/intel/suggest', async (c) =>
    c.json(await core.competitors.suggest(c.get('actor'), { appId: c.req.query('appId'), term: c.req.query('term'), country: c.req.query('country') })),
  );
  api.get('/competitors', async (c) => c.json(await core.competitors.list(c.get('actor'), { appId: c.req.query('appId') })));
  api.post('/competitors', async (c) => c.json(await core.competitors.create(c.get('actor'), await c.req.json()), 201));
  api.get('/competitors/:id', async (c) => c.json(await core.competitors.get(c.get('actor'), c.req.param('id'))));
  api.patch('/competitors/:id', async (c) => c.json(await core.competitors.update(c.get('actor'), c.req.param('id'), await c.req.json())));
  api.delete('/competitors/:id', async (c) => c.json(await core.competitors.remove(c.get('actor'), c.req.param('id'))));
  api.post('/competitors/scan', async (c) => c.json(await core.competitors.scan(c.get('actor'))));
  api.post('/competitors/:id/scan', async (c) => c.json(await core.competitors.scan(c.get('actor'), c.req.param('id'))));
  api.get('/intel/activity', async (c) =>
    c.json(await core.competitors.activity(c.get('actor'), { days: c.req.query('days') ? Number(c.req.query('days')) : undefined, appId: c.req.query('appId') })),
  );
  api.get('/intel/ads', async (c) => {
    const q = c.req.query();
    const bool = (v?: string) => (v === undefined ? undefined : v === 'true' || v === '1');
    return c.json(
      await core.competitors.ads(c.get('actor'), {
        competitorId: q.competitorId,
        appId: q.appId,
        status: q.status as never,
        source: q.source,
        platform: q.platform,
        q: q.q,
        saved: bool(q.saved),
        winners: bool(q.winners),
        sort: q.sort as never,
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });
  api.post('/intel/ads/:id/save', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { saved?: boolean };
    return c.json(await core.competitors.save(c.get('actor'), c.req.param('id'), body.saved !== false));
  });
  // App Store optimization: keyword ranks and listing changes
  api.get('/aso/keywords', async (c) =>
    c.json(await core.aso.keywords(c.get('actor'), { appId: c.req.query('appId') ?? '', country: c.req.query('country'), days: c.req.query('days') ? Number(c.req.query('days')) : undefined })),
  );
  api.post('/aso/keywords', async (c) => c.json(await core.aso.addKeywords(c.get('actor'), await c.req.json()), 201));
  api.delete('/aso/keywords/:id', async (c) => c.json(await core.aso.removeKeyword(c.get('actor'), c.req.param('id'))));
  api.post('/aso/refresh', async (c) => c.json(await core.aso.refresh(c.get('actor'), (await c.req.json().catch(() => ({}))) as { appId?: string })));
  api.get('/aso/listings', async (c) => c.json(await core.aso.listings(c.get('actor'), { appId: c.req.query('appId') })));
  api.get('/aso/events', async (c) =>
    c.json(await core.aso.events(c.get('actor'), { limit: c.req.query('limit') ? Number(c.req.query('limit')) : undefined, iosAppStoreId: c.req.query('iosAppStoreId') })),
  );
  api.get('/goals', async (c) => c.json({ data: await core.goals.list(c.get('actor'), { appId: c.req.query('appId') }) }));
  api.post('/goals', async (c) => c.json(await core.goals.set(c.get('actor'), await c.req.json()), 201));
  api.delete('/goals/:id', async (c) => (await core.goals.remove(c.get('actor'), c.req.param('id')), c.body(null, 204)));
  api.get('/insights', async (c) =>
    c.json(await core.insights.list(c.get('actor'), { status: c.req.query('status') as never, appId: c.req.query('appId'), limit: c.req.query('limit') as never })),
  );
  api.post('/insights/run', async (c) => c.json(await core.insights.runNow(c.get('actor'))));
  api.post('/insights/seen', async (c) => (await core.insights.markSeen(c.get('actor')), c.body(null, 204)));
  api.patch('/insights/:id', async (c) => c.json(await core.insights.setStatus(c.get('actor'), c.req.param('id'), ((await c.req.json()) as { status?: unknown }).status)));
  api.get('/reports', async (c) => c.json({ data: await core.insights.reports(c.get('actor')) }));
  api.post('/reports', async (c) => c.json(await core.insights.generate(c.get('actor'), await c.req.json().catch(() => ({}))), 201));
  api.get('/reports/:id', async (c) => c.json(await core.insights.report(c.get('actor'), c.req.param('id'))));
  api.post('/reports/:id/narrative', async (c) => c.json(await core.insights.narrate(c.get('actor'), c.req.param('id'), await c.req.json().catch(() => ({})))));
  api.post('/ai/keywords', async (c) => c.json(await core.assistant.keywordIdeas(c.get('actor'), await c.req.json())));
  api.post('/ai/competitor-brief', async (c) => c.json(await core.assistant.competitorBrief(c.get('actor'), await c.req.json())));

  // AI assistant (on when the server has an Anthropic key)
  api.get('/ai', (c) => c.json(core.assistant.status()));
  api.post('/ai/captions', async (c) => c.json(await core.assistant.captions(c.get('actor'), await c.req.json())));
  api.post('/ai/reply', async (c) => c.json(await core.assistant.draftReply(c.get('actor'), await c.req.json())));

  // Video templates
  api.get('/video/templates', (c) => c.json({ data: core.videos.templates() }));
  api.get('/video/renders', async (c) => c.json({ data: await core.videos.list(c.get('actor'), { status: list(c.req.query('status')) }) }));
  api.post('/video/renders', async (c) => c.json({ data: await core.videos.render(c.get('actor'), await c.req.json()) }, 202));
  api.get('/video/renders/:id', async (c) => c.json(await core.videos.get(c.get('actor'), c.req.param('id'))));

  // Store reviews
  api.get('/reviews', async (c) => {
    const q = c.req.query();
    return c.json(
      await core.reviews.list(c.get('actor'), {
        appId: q.appId,
        provider: q.provider,
        maxRating: q.maxRating ? Number(q.maxRating) : undefined,
        unanswered: q.unanswered === 'true' ? true : undefined,
        days: q.days ? Number(q.days) : undefined,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
    );
  });

  // Automation rules
  api.get('/rules', async (c) => c.json({ data: await core.rules.list(c.get('actor')) }));
  api.post('/rules', async (c) => c.json(await core.rules.create(c.get('actor'), await c.req.json()), 201));
  api.patch('/rules/:id', async (c) => c.json(await core.rules.update(c.get('actor'), c.req.param('id'), await c.req.json())));
  api.delete('/rules/:id', async (c) => {
    await core.rules.remove(c.get('actor'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.get('/rules/:id/preview', async (c) => c.json(await core.rules.preview(c.get('actor'), c.req.param('id'))));

  // Workspace settings (guardrails, notifications)
  api.get('/settings', async (c) => c.json(await core.settings.get(c.get('actor'))));
  api.patch('/settings', async (c) => c.json(await core.settings.update(c.get('actor'), await c.req.json())));
  api.post('/settings/test-notification', async (c) => {
    requireAdminUser(c.get('actor'));
    return c.json({ sent: await core.notify.send(c.get('actor').workspaceId, 'Orbitry test notification') });
  });

  // Members & invites (dashboard users only)
  api.get('/members', async (c) => c.json(await core.members.list(c.get('actor'))));
  api.post('/invites', async (c) => c.json(await core.members.invite(c.get('actor'), await c.req.json()), 201));
  api.delete('/invites/:id', async (c) => {
    await core.members.revokeInvite(c.get('actor'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.patch('/members/:userId', async (c) => {
    await core.members.setRole(c.get('actor'), c.req.param('userId'), await c.req.json());
    return c.body(null, 204);
  });
  api.delete('/members/:userId', async (c) => {
    await core.members.remove(c.get('actor'), c.req.param('userId'));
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
