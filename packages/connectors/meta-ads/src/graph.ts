import { createHmac } from 'node:crypto';
import { ConnectorError } from '@orbitry/connector-sdk';

export const DEFAULT_API_VERSION = 'v26.0';

export interface GraphAuth {
  accessToken: string;
  appSecret?: string | undefined;
}

interface GraphErrorBody {
  error?: { message?: string; type?: string; code?: number; error_subcode?: number; fbtrace_id?: string };
}

/** Meta error codes that mean "slow down": app/user/account level throttling. */
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80003, 80004, 80014]);

export function graphErrorMessage(status: number, body: GraphErrorBody | null): string {
  const e = body?.error;
  if (!e) return `Meta API HTTP ${status}`;
  if (e.code === 190) return `Meta access token is invalid or expired (code 190). Create a new token and update the connection.`;
  if (e.code === 200 || e.code === 10) return `Missing permission (code ${e.code}): ${e.message}. The token needs ads_read on this ad account.`;
  if (e.code !== undefined && RATE_LIMIT_CODES.has(e.code)) return `Meta API rate limit hit (code ${e.code}). Orbitry will retry on the next scheduled sync.`;
  return `Meta API error${e.code ? ` ${e.code}` : ''}: ${e.message ?? 'unknown'}${e.fbtrace_id ? ` (fbtrace_id ${e.fbtrace_id})` : ''}`;
}

export class GraphClient {
  constructor(
    private readonly f: typeof fetch,
    private readonly auth: GraphAuth,
    private readonly version: string = DEFAULT_API_VERSION,
    private readonly signal?: AbortSignal,
  ) {}

  private url(pathOrUrl: string, params: Record<string, string> = {}): URL {
    const url = pathOrUrl.startsWith('https://')
      ? new URL(pathOrUrl)
      : new URL(`https://graph.facebook.com/${this.version}/${pathOrUrl.replace(/^\//, '')}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    // Never put the token in the URL (it would leak into logs and paging links); it goes in the header.
    url.searchParams.delete('access_token');
    if (this.auth.appSecret) {
      url.searchParams.set(
        'appsecret_proof',
        createHmac('sha256', this.auth.appSecret).update(this.auth.accessToken).digest('hex'),
      );
    }
    return url;
  }

  async get<T>(pathOrUrl: string, params: Record<string, string> = {}): Promise<T> {
    const res = await this.f(this.url(pathOrUrl, params), {
      headers: { Authorization: `Bearer ${this.auth.accessToken}`, Accept: 'application/json' },
      signal: this.signal,
    });
    const body = (await res.json().catch(() => null)) as (T & GraphErrorBody) | null;
    if (!res.ok || body?.error) throw new ConnectorError(graphErrorMessage(res.status, body), res.status);
    return body as T;
  }

  /** Graph writes take form-encoded params in the body. */
  async post<T>(path: string, params: Record<string, string>): Promise<T> {
    const res = await this.f(this.url(path), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.auth.accessToken}`,
        'content-type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(params),
      signal: this.signal,
    });
    const body = (await res.json().catch(() => null)) as (T & GraphErrorBody) | null;
    if (!res.ok || body?.error) throw new ConnectorError(graphErrorMessage(res.status, body), res.status);
    return body as T;
  }

  /** Follow `paging.next` until exhausted (or `maxPages`, as a safety net). */
  async *paginate<T>(path: string, params: Record<string, string>, maxPages = 200): AsyncGenerator<T> {
    let next: string | undefined = undefined;
    for (let page = 0; page < maxPages; page++) {
      const body: { data?: T[]; paging?: { next?: string } } = next
        ? await this.get(next)
        : await this.get(path, params);
      for (const item of body.data ?? []) yield item;
      next = body.paging?.next;
      if (!next) return;
    }
    throw new ConnectorError(`Meta API returned more than ${maxPages} pages for ${path}; narrow the date range.`);
  }
}
