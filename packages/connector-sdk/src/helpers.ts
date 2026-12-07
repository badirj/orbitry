import { sign } from 'node:crypto';
import { ConnectorError } from './errors';
import type { DateRange } from './index';

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

/**
 * Sign a JWT with a PEM private key. ES256 signatures use the raw r||s (IEEE P1363) form that
 * JOSE expects, not DER.
 */
export function signJwt(opts: {
  alg: 'ES256' | 'RS256';
  privateKey: string;
  payload: Record<string, unknown>;
  header?: Record<string, unknown>;
}): string {
  const header = { alg: opts.alg, typ: 'JWT', ...opts.header };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(opts.payload))}`;
  const key = normalizePem(opts.privateKey);
  const sig =
    opts.alg === 'ES256'
      ? sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' })
      : sign('sha256', Buffer.from(input), key);
  return `${input}.${b64url(sig)}`;
}

/** Keys pasted into a form often lose their newlines or arrive with literal "\n". */
export function normalizePem(pem: string): string {
  const s = pem.trim().replace(/\\n/g, '\n');
  const m = s.match(/^(-----BEGIN [A-Z ]+-----)([\s\S]+?)(-----END [A-Z ]+-----)$/);
  if (!m) return s;
  // Re-wrap the base64 body at 64 characters: pasting into a one-line field drops the newlines.
  const body = m[2]!.replace(/\s+/g, '');
  return `${m[1]}\n${body.match(/.{1,64}/g)!.join('\n')}\n${m[3]}\n`;
}

/** Minimal RFC 4180 parser (quotes, escaped quotes, CRLF). Returns objects keyed by header. */
export function parseDelimited(text: string, delimiter = ','): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (!head) return [];
  const keys = head.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

/** Decode report bytes that may be UTF-8 or UTF-16LE (Google Play exports) with a BOM. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return Buffer.from(bytes.subarray(2)).toString('utf16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    const swapped = Buffer.from(bytes.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  return Buffer.from(bytes).toString('utf8');
}

export function toNumber(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v !== 'string' || v.trim() === '') return 0;
  const n = Number(v.replace(/[, ]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/** Round money to cents. */
export const cents = (v: number) => Math.round(v * 100) / 100;

/**
 * Multiplier from an account currency to USD. Connectors take an explicit `fxRateToUsd`
 * instead of silently guessing a rate.
 */
export function usdMultiplier(currency: string | undefined | null, fxRateToUsd: number | undefined, what: string): number {
  const c = (currency ?? 'USD').toUpperCase();
  if (c === 'USD') return 1;
  if (fxRateToUsd) return fxRateToUsd;
  throw new ConnectorError(`${what} reports in ${c}. Set fxRateToUsd in the connection config so amounts can be shown in USD.`, 400);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function eachDay(range: DateRange): string[] {
  const out: string[] = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Split a range into windows of at most `maxDays` (APIs often cap report ranges). */
export function chunkRange(range: DateRange, maxDays: number): DateRange[] {
  const out: DateRange[] = [];
  for (let from = range.from; from <= range.to; from = addDays(from, maxDays)) {
    const end = addDays(from, maxDays - 1);
    out.push({ from, to: end < range.to ? end : range.to });
  }
  return out;
}

/** Read a JSON error body for a message without ever echoing request secrets. */
export async function readError(res: Response, label: string): Promise<ConnectorError> {
  const text = await res.text().catch(() => '');
  let message = text.slice(0, 300);
  try {
    const j = JSON.parse(text) as Record<string, any>;
    message =
      j?.error?.message ?? j?.error_description ?? j?.message ?? j?.errors?.[0]?.detail ?? j?.errors?.[0]?.title ?? message;
  } catch {
    /* not JSON */
  }
  return new ConnectorError(`${label} HTTP ${res.status}: ${message}`, res.status);
}
