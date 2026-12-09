import { isPrivateHost } from './services/settings';

/** Only http(s) to public hosts. Lexical: DNS rebinding and redirects still need network-level egress rules. */
export function isPublicHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !isPrivateHost(u.hostname);
  } catch {
    return false;
  }
}

/** The fetch connectors get: user-configured hosts (self-hosted PostHog...) must not reach the private network. */
export function guardedFetch(inner: typeof fetch, allowPrivate: boolean): typeof fetch {
  if (allowPrivate) return inner;
  return ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!isPublicHttpUrl(url)) {
      return Promise.reject(new Error(`Blocked request to a private or non-HTTP address (${new URL(url).host || url}). Set ORBITRY_ALLOW_PRIVATE_HOSTS=true to allow it.`));
    }
    return inner(input, init);
  }) as typeof fetch;
}
