import { NextResponse, type NextRequest } from 'next/server';

/** Set by the API (apps/api/src/app.ts, SESSION_COOKIE) on this origin through the /api rewrite. */
const SESSION_COOKIE = 'orb_session';

/** Pages that work signed out; keep in step with PUBLIC_PAGES in lib/api.ts. */
const PUBLIC_PAGES = /^\/(login|forgot-password|reset-password|verify-email|invite|site|pricing|privacy|terms)(\/|$)/;

/** API paths next.config.ts rewrites to the API at the root: webhooks, links, SDK, MCP. Never redirect them. */
const PASSTHROUGH = /^\/(webhooks|l|media|sdk|mcp|health|\.well-known|auth|billing\/stripe)(\/|$)/;

/**
 * Send signed-out visitors to the sign-in (or, at the root, the product page) before the
 * dashboard renders, instead of painting an empty shell and firing requests that all 401.
 * Only the cookie's presence is checked here: an expired session still falls back to the
 * redirect in lib/api.ts.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PAGES.test(pathname) || PASSTHROUGH.test(pathname) || request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  return NextResponse.redirect(new URL(pathname === '/' ? '/site' : '/login', request.url));
}

export const config = {
  // Not the API, Next's own files, or anything with a file extension (logos, icons, robots.txt).
  matcher: ['/((?!api/|_next/|opengraph-image|.*\\.\\w+$).*)'],
};
