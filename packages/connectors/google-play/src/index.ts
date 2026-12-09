import {
  ConnectorError,
  decodeText,
  defineConnector,
  parseDelimited,
  readError,
  signJwt,
  toNumber,
  type MetricPoint,
  type ReviewRecord,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

const SCOPE = 'https://www.googleapis.com/auth/devstorage.read_only https://www.googleapis.com/auth/androidpublisher';
const PUBLISHER = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

const serviceAccount = z.object({
  client_email: z.string().email(),
  private_key: z.string().min(50),
  token_uri: z.string().url().optional(),
});

const credentialsSchema = z.object({
  serviceAccountJson: z
    .string()
    .min(50)
    .describe('JSON key of a service account invited in Play Console > Users and permissions (View app information and download bulk reports)'),
});

const configSchema = z.object({
  bucket: z
    .string()
    .transform((v) => v.replace(/^gs:\/\//, '').replace(/\/.*$/, ''))
    .pipe(z.string().regex(/^pubsite_prod_[a-z_0-9]+$/, 'Looks like pubsite_prod_rev_0123456789… (Play Console > Download reports > Copy Cloud Storage URI)'))
    .describe('Cloud Storage bucket of your Play Console reports, e.g. pubsite_prod_rev_01234567890123456789'),
  packageName: z.string().regex(/^[a-zA-Z][\w]*(\.[a-zA-Z_][\w]*)+$/).describe('Android package name, e.g. com.example.app'),
  syncReviews: z.boolean().default(true).describe('Also pull reviews with text from the last 7 days (the Play API only keeps a week). Needs "Reply to reviews" permission'),
});

interface PlayTime { seconds?: string }
interface PlayReview {
  reviewId: string;
  authorName?: string;
  comments?: {
    userComment?: { text?: string; lastModified?: PlayTime; starRating?: number; reviewerLanguage?: string; appVersionName?: string };
    developerComment?: { text?: string; lastModified?: PlayTime };
  }[];
}
const iso = (t?: PlayTime) => (t?.seconds ? new Date(Number(t.seconds) * 1000).toISOString() : null);

/** Map androidpublisher reviews. Exported for tests. */
export function mapPlayReviews(list: PlayReview[]): ReviewRecord[] {
  const out: ReviewRecord[] = [];
  for (const r of list) {
    const user = r.comments?.find((c) => c.userComment)?.userComment;
    const dev = r.comments?.find((c) => c.developerComment)?.developerComment;
    if (!user) continue;
    out.push({
      externalId: r.reviewId,
      rating: user.starRating ?? 0,
      body: (user.text ?? '').trim(),
      author: r.authorName ?? null,
      language: user.reviewerLanguage ?? null,
      appVersion: user.appVersionName ?? null,
      createdAt: iso(user.lastModified) ?? new Date().toISOString(),
      reply: dev?.text ? { body: dev.text, updatedAt: iso(dev.lastModified) } : null,
    });
  }
  return out;
}

async function fetchPlayReviews(f: typeof fetch, token: string, pkg: string, signal?: AbortSignal) {
  const out: ReviewRecord[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 20; page++) {
    const url = new URL(`${PUBLISHER}/${pkg}/reviews`);
    url.searchParams.set('maxResults', '100');
    if (pageToken) url.searchParams.set('token', pageToken);
    const res = await f(url, { headers: { Authorization: `Bearer ${token}` }, signal });
    if (res.status === 403 || res.status === 401) return null;
    if (!res.ok) throw await readError(res, 'Google Play reviews');
    const body = (await res.json()) as { reviews?: PlayReview[]; tokenPagination?: { nextPageToken?: string } };
    out.push(...mapPlayReviews(body.reviews ?? []));
    pageToken = body.tokenPagination?.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

export function parseServiceAccount(json: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new ConnectorError('serviceAccountJson is not valid JSON', 400);
  }
  const parsed = serviceAccount.safeParse(raw);
  if (!parsed.success) throw new ConnectorError('serviceAccountJson must contain client_email and private_key', 400);
  return parsed.data;
}

async function accessToken(f: typeof fetch, json: string, signal?: AbortSignal): Promise<string> {
  const sa = parseServiceAccount(json);
  const now = Math.floor(Date.now() / 1000);
  const aud = sa.token_uri ?? 'https://oauth2.googleapis.com/token';
  const assertion = signJwt({
    alg: 'RS256',
    privateKey: sa.private_key,
    payload: { iss: sa.client_email, scope: SCOPE, aud, iat: now, exp: now + 3600 },
  });
  const res = await f(aud, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal,
  });
  if (!res.ok) throw await readError(res, 'Google OAuth');
  return ((await res.json()) as { access_token: string }).access_token;
}

/** Months (YYYYMM) touched by a date range. */
export function monthsOf(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7));
  while (y * 12 + m <= end) {
    out.push(`${y}${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

const pick = (r: Record<string, string>, ...names: string[]) => {
  for (const n of names) if (r[n] !== undefined && r[n] !== '') return toNumber(r[n]);
  return undefined;
};

/** Map a monthly `installs_<pkg>_<YYYYMM>_country.csv` export. Exported for tests. */
export function mapInstallsCsv(csv: string, from: string, to: string): MetricPoint[] {
  const out: MetricPoint[] = [];
  for (const r of parseDelimited(csv)) {
    const date = r.Date ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to) continue;
    const country = /^[A-Z]{2}$/i.test(r.Country ?? '') ? r.Country!.toUpperCase() : 'ZZ';
    const base = { date, mode: 'set' as const, platform: 'android' as const, country, source: 'google-play' };
    // Column names changed over the years; prefer user-level counts.
    const installs = pick(r, 'Daily User Installs', 'Install events', 'Daily Device Installs');
    const uninstalls = pick(r, 'Daily User Uninstalls', 'Uninstall events', 'Daily Device Uninstalls');
    if (installs !== undefined) out.push({ ...base, metric: 'installs', value: installs });
    if (uninstalls !== undefined) out.push({ ...base, metric: 'uninstalls', value: uninstalls });
  }
  return out;
}

async function download(f: typeof fetch, token: string, bucket: string, object: string, signal?: AbortSignal) {
  const url = `https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(object)}?alt=media`;
  const res = await f(url, { headers: { Authorization: `Bearer ${token}` }, signal });
  if (res.status === 404) return null;
  if (res.status === 403) {
    throw new ConnectorError(
      'The service account cannot read the Play reports bucket (403). Invite it in Play Console with "View app information and download bulk reports".',
      403,
    );
  }
  if (!res.ok) throw await readError(res, 'Cloud Storage');
  return decodeText(new Uint8Array(await res.arrayBuffer()));
}

export const googlePlay = defineConnector({
  id: 'google-play',
  category: 'stores',
  name: 'Google Play',
  description: 'Daily installs and uninstalls per country from the Play Console statistics exports in Cloud Storage.',
  docsUrl: 'https://support.google.com/googleplay/android-developer/answer/6135870',
  capabilities: ['read:metrics', 'read:reviews'],
  scope: 'app',
  // Play updates the monthly files once a day, a few days behind.
  lookbackDays: 5,
  backfillDays: 30,
  minSyncIntervalMinutes: 720,
  credentialsSchema,
  configSchema,

  reviewActions: {
    maxReplyLength: 350,
    async reply({ credentials, config, fetch: f, signal }, { reviewId, text }) {
      const token = await accessToken(f, credentials.serviceAccountJson, signal);
      const res = await f(`${PUBLISHER}/${config.packageName}/reviews/${encodeURIComponent(reviewId)}:reply`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ replyText: text }),
        signal,
      });
      if (res.status === 403) throw new ConnectorError('The service account lacks the "Reply to reviews" permission in Play Console.', 403);
      if (!res.ok) throw await readError(res, 'Google Play');
    },
  },

  async testConnection({ credentials, config, fetch: f, signal }) {
    const token = await accessToken(f, credentials.serviceAccountJson, signal);
    const res = await f(`https://storage.googleapis.com/storage/v1/b/${config.bucket}/o?prefix=stats/installs/&maxResults=1`, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    });
    if (!res.ok) throw await readError(res, 'Cloud Storage');
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const token = await accessToken(f, credentials.serviceAccountJson, signal);
    const metrics: MetricPoint[] = [];
    for (const month of monthsOf(range.from, range.to)) {
      const object = `stats/installs/installs_${config.packageName}_${month}_country.csv`;
      const csv = await download(f, token, config.bucket, object, signal);
      if (csv === null) {
        logger.warn('google-play report not found', { object });
        continue;
      }
      metrics.push(...mapInstallsCsv(csv, range.from, range.to));
    }
    let reviews: ReviewRecord[] | undefined;
    if (config.syncReviews) {
      const got = await fetchPlayReviews(f, token, config.packageName, signal);
      if (got === null) logger.warn('google-play: service account cannot read reviews; skipping');
      else reviews = got;
    }
    return { metrics, reviews };
  },
});

export default googlePlay;
