import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { utcDay } from '@orbitry/connector-sdk';
import { tables } from '@orbitry/db';
import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { conflict, notFound, unauthorized } from '../errors';
import { newId } from '../ids';
import { auditService } from './audit';
import { writeMetricPoints } from './metrics';

/**
 * MMP-lite: first-open attribution without advertising ids or fingerprinting.
 * - Android: the Play Install Referrer carries our click id (deterministic) or utm/gclid.
 * - iOS: Apple Ads via the AdServices token; SKAdNetwork postbacks for every other network.
 * - Links: /l/:slug -> right store, with the click id in the Play referrer.
 */

/** Apple's NIST P-256 key for SKAdNetwork 2.1+ signatures (developer.apple.com, "Verifying an install-validation postback"). */
const APPLE_SKAN_KEY = createPublicKey({
  key: Buffer.from(
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEWdp8GPcGqmhgzEFj9Z2nSpQVddayaPe4FMzqM9wib1+aHaaIzoHoLN9zW4K8y4SPykE3YVK3sVqW6Af0lfx3gg==',
    'base64',
  ),
  format: 'der',
  type: 'spki',
});

type Postback = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'boolean' ? String(v) : v === undefined || v === null ? undefined : String(v));

/** The signed string, per version. Version 4 order is from Apple's docs; 3 and 2.x follow the same scheme. */
export function skanSignedString(p: Postback): string | null {
  const v = String(p.version ?? '');
  const sourceApp = p['source-app-id'] !== undefined ? str(p['source-app-id']) : str(p['source-domain']);
  let fields: (string | undefined)[];
  if (v.startsWith('4')) {
    fields = [v, str(p['ad-network-id']), str(p['source-identifier']), str(p['app-id']), str(p['transaction-id']), str(p.redownload), sourceApp, str(p['fidelity-type']), str(p['did-win']), str(p['postback-sequence-index'])];
  } else if (v === '3.0') {
    fields = [v, str(p['ad-network-id']), str(p['campaign-id']), str(p['app-id']), str(p['transaction-id']), str(p.redownload), sourceApp, str(p['fidelity-type']), str(p['did-win'])];
  } else if (v === '2.2') {
    fields = [v, str(p['ad-network-id']), str(p['campaign-id']), str(p['app-id']), str(p['transaction-id']), str(p.redownload), sourceApp, str(p['fidelity-type'])];
  } else if (v === '2.1') {
    fields = [v, str(p['ad-network-id']), str(p['campaign-id']), str(p['app-id']), str(p['transaction-id']), str(p.redownload), sourceApp];
  } else {
    return null;
  }
  // Optional fields (source app/domain) are left out when absent, not sent empty.
  return fields.filter((f) => f !== undefined).join('⁣');
}

export function verifySkanPostback(p: Postback): boolean {
  const signed = skanSignedString(p);
  const sig = p['attribution-signature'];
  if (!signed || typeof sig !== 'string') return false;
  try {
    return verify('sha256', Buffer.from(signed, 'utf8'), APPLE_SKAN_KEY, Buffer.from(sig, 'base64'));
  } catch {
    return false;
  }
}

/** Parse a Play Install Referrer string (URL-encoded query). Exported for tests. */
export function parseReferrer(referrer: string | undefined) {
  const q = new URLSearchParams(referrer ?? '');
  const source = q.get('utm_source') ?? undefined;
  const medium = q.get('utm_medium') ?? undefined;
  const organic = !referrer || (source === 'google-play' && (medium === 'organic' || !medium)) || source === '(not set)';
  return {
    clickId: q.get('orb_click') ?? undefined,
    gclid: q.get('gclid') ?? undefined,
    source: organic ? undefined : source,
    campaign: q.get('utm_campaign') ?? '',
  };
}

const slugify = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown';

export const installInput = z.object({
  ingestKey: z.string().min(10),
  platform: z.enum(['ios', 'android']),
  deviceId: z.string().min(8).max(100),
  appVersion: z.string().max(40).optional(),
  country: z.string().regex(/^[A-Za-z]{2}$/).optional(),
  /** Android: raw Play Install Referrer string. */
  installReferrer: z.string().max(2000).optional(),
  /** iOS: AAAttribution.attributionToken(). */
  appleAttributionToken: z.string().max(4000).optional(),
});

export const linkInput = z.object({
  appId: z.string(),
  name: z.string().trim().min(1).max(100),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,40}$/, '3-41 lowercase letters, digits or dashes').optional(),
  source: z.string().trim().min(1).max(60),
  campaign: z.string().trim().max(100).default(''),
  deepLinkPath: z.string().startsWith('/').max(500).optional(),
  fallbackUrl: z.url().optional(),
});

export function attributionService(ctx: CoreContext) {
  const { db } = ctx;
  const audit = auditService(ctx);
  const t = tables;

  /** Apple Ads attribution for an AdServices token. Retries 404s (record not ready) as Apple recommends. */
  async function appleAds(token: string, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await ctx.fetch('https://api-adservices.apple.com/api/v1/', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: token,
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return (await res.json()) as Record<string, unknown>;
      if (res.status === 400) return null;
      if (res.status !== 404 && res.status < 500) return null;
      if (attempt < 2) await wait(5000);
    }
    return null;
  }

  /**
   * Which workspace gets a postback for an App Store id. Anyone can type an App Store id, so when several
   * apps claim it, only one with a working App Store Connect connection (credentials that can see it) wins;
   * if that is still ambiguous the postback stays unassigned.
   */
  async function skanOwner(appStoreId: string) {
    const candidates = await db.select().from(t.apps).where(eq(t.apps.iosAppStoreId, appStoreId));
    if (candidates.length <= 1) return candidates[0];
    const proven = await db
      .selectDistinct({ appId: t.connections.appId })
      .from(t.connections)
      .where(and(eq(t.connections.provider, 'app-store-connect'), eq(t.connections.status, 'active'), isNotNull(t.connections.lastSyncedAt)));
    const owners = candidates.filter((a) => proven.some((p) => p.appId === a.id));
    return owners.length === 1 ? owners[0] : undefined;
  }

  async function appFor(ingestKey: string) {
    const [app] = await db.select().from(t.apps).where(eq(t.apps.ingestKey, ingestKey));
    if (!app) throw unauthorized('Unknown ingest key');
    return app;
  }

  return {
    internals: { appleAds },

    // ---------- SDK ingestion (public, authenticated by the publishable ingest key) ----------

    async recordInstall(raw: unknown) {
      const input = installInput.parse(raw);
      const app = await appFor(input.ingestKey);
      const [existing] = await db
        .select()
        .from(t.sdkInstalls)
        .where(and(eq(t.sdkInstalls.appId, app.id), eq(t.sdkInstalls.deviceId, input.deviceId)));
      if (existing) return { installId: existing.id, firstOpen: false, ...result(existing, null) };

      let matchType: 'link_click' | 'play_referrer' | 'apple_ads' | 'organic' = 'organic';
      let source = 'organic';
      let campaign = '';
      let clickId: string | null = null;
      let deepLinkPath: string | null = null;
      let attribution: Record<string, unknown> = {};
      const id = newId('ins');

      if (input.platform === 'android' && input.installReferrer) {
        const ref = parseReferrer(input.installReferrer);
        attribution = { referrer: input.installReferrer };
        const [found] = ref.clickId
          ? await db
              .select({ click: t.linkClicks, link: t.links })
              .from(t.linkClicks)
              .innerJoin(t.links, eq(t.links.id, t.linkClicks.linkId))
              .where(and(eq(t.linkClicks.id, ref.clickId), eq(t.links.appId, app.id), isNull(t.linkClicks.installId)))
          : [];
        // A click attributes one install: claim it atomically so a replayed referrer cannot mint more.
        const claimed = found
          ? await db.update(t.linkClicks).set({ installId: id }).where(and(eq(t.linkClicks.id, found.click.id), isNull(t.linkClicks.installId))).returning({ id: t.linkClicks.id })
          : [];
        const click = claimed.length ? found : undefined;
        if (click) {
          matchType = 'link_click';
          source = click.link.source;
          campaign = click.link.campaign;
          clickId = click.click.id;
          deepLinkPath = click.link.deepLinkPath;
        } else if (ref.gclid) {
          matchType = 'play_referrer';
          source = 'google_ads';
          campaign = ref.campaign;
        } else if (ref.source) {
          matchType = 'play_referrer';
          source = ref.source;
          campaign = ref.campaign;
        }
      }

      if (input.platform === 'ios' && input.appleAttributionToken) {
        const rec = await appleAds(input.appleAttributionToken).catch(() => null);
        if (rec?.attribution === true) {
          matchType = 'apple_ads';
          source = 'apple_ads';
          // Same id as the Apple Ads connector's campaigns, so installs join their spend.
          campaign = String(rec.campaignId ?? '');
          attribution = rec;
        }
      }

      const [row] = await db
        .insert(t.sdkInstalls)
        .values({
          id,
          workspaceId: app.workspaceId,
          appId: app.id,
          deviceId: input.deviceId,
          platform: input.platform,
          appVersion: input.appVersion ?? null,
          country: input.country?.toUpperCase() ?? null,
          matchType,
          source: slugify(source),
          campaign,
          clickId,
          attribution,
        })
        .onConflictDoNothing()
        .returning();
      if (!row) {
        // Two first opens raced; the other one won.
        const [other] = await db.select().from(t.sdkInstalls).where(and(eq(t.sdkInstalls.appId, app.id), eq(t.sdkInstalls.deviceId, input.deviceId)));
        return { installId: other!.id, firstOpen: false, ...result(other!, null) };
      }
      await writeMetricPoints(db, app.workspaceId, app.id, 'orbitry', [
        {
          date: utcDay(new Date()),
          metric: 'attributed_installs',
          value: 1,
          mode: 'increment',
          platform: input.platform,
          country: input.country?.toUpperCase() ?? 'ZZ',
          source: `orbitry:${slugify(source)}`,
          campaignId: campaign,
        },
      ]);
      return { installId: id, firstOpen: true, ...result(row, deepLinkPath) };

      function result(r: typeof t.sdkInstalls.$inferSelect, deep: string | null) {
        return { matchType: r.matchType, source: r.source, campaign: r.campaign, deepLinkPath: deep };
      }
    },

    /** SKAdNetwork developer copies. Always answer 200 (Apple retries otherwise); store everything, count only verified, winning, first postbacks. */
    async recordSkanPostback(p: Postback) {
      const verified = verifySkanPostback(p);
      const appStoreId = str(p['app-id']);
      const app = appStoreId ? await skanOwner(appStoreId) : undefined;
      const transactionId = str(p['transaction-id']);
      if (!transactionId) return { stored: false };
      const sequenceIndex = Number(p['postback-sequence-index'] ?? 0);
      const [row] = await db
        .insert(t.skanPostbacks)
        .values({
          id: newId('skn'),
          workspaceId: app?.workspaceId ?? null,
          appId: app?.id ?? null,
          transactionId,
          version: String(p.version ?? ''),
          adNetworkId: String(p['ad-network-id'] ?? ''),
          sourceId: str(p['source-identifier'] ?? p['campaign-id']) ?? null,
          fineValue: p['conversion-value'] === undefined ? null : Number(p['conversion-value']),
          coarseValue: str(p['coarse-conversion-value']) ?? null,
          sequenceIndex,
          redownload: p.redownload === true ? 'yes' : 'no',
          verified: verified ? 'yes' : 'no',
          raw: p,
        })
        .onConflictDoNothing()
        .returning();
      const counts = row && verified && app && sequenceIndex === 0 && p['did-win'] !== false && p.redownload !== true;
      if (counts) {
        await writeMetricPoints(db, app.workspaceId, app.id, 'skan', [
          {
            date: utcDay(new Date()),
            metric: 'skan_installs',
            value: 1,
            mode: 'increment',
            platform: 'ios',
            source: `skan:${slugify(String(p['ad-network-id']))}`,
            campaignId: row.sourceId ?? '',
          },
        ]);
      }
      return { stored: Boolean(row), verified, counted: Boolean(counts) };
    },

    // ---------- Links ----------

    /** The app is installed and a universal/app link opened it: count the click and hand over the in-app path. */
    async resolve(ingestKey: string, slug: string, platform: 'ios' | 'android') {
      const app = await appFor(ingestKey);
      const [link] = await db.select().from(t.links).where(and(eq(t.links.slug, slug), eq(t.links.appId, app.id)));
      if (!link) throw notFound('Link');
      await db.insert(t.linkClicks).values({ id: `clk_${randomBytes(12).toString('base64url')}`, linkId: link.id, platform });
      await db.update(t.links).set({ clicks: sql`${t.links.clicks} + 1` }).where(eq(t.links.id, link.id));
      return { deepLinkPath: link.deepLinkPath, source: link.source, campaign: link.campaign };
    },

    async click(slug: string, userAgent: string) {
      const [link] = await db.select().from(t.links).where(eq(t.links.slug, slug));
      if (!link) return null;
      const [app] = await db.select().from(t.apps).where(eq(t.apps.id, link.appId));
      if (!app) return null;
      const ua = userAgent.toLowerCase();
      const platform = /android/.test(ua) ? 'android' : /iphone|ipad|ipod/.test(ua) ? 'ios' : 'other';
      const clickId = `clk_${randomBytes(12).toString('base64url')}`;
      await db.insert(t.linkClicks).values({ id: clickId, linkId: link.id, platform });
      await db.update(t.links).set({ clicks: sql`${t.links.clicks} + 1` }).where(eq(t.links.id, link.id));
      const ios = app.iosAppStoreId ? `https://apps.apple.com/app/id${app.iosAppStoreId}` : null;
      if (platform === 'android' && app.androidPackage) {
        const referrer = new URLSearchParams({ utm_source: link.source, utm_campaign: link.campaign, orb_click: clickId }).toString();
        return `https://play.google.com/store/apps/details?id=${encodeURIComponent(app.androidPackage)}&referrer=${encodeURIComponent(referrer)}`;
      }
      if (platform === 'ios' && ios) return ios;
      return link.fallbackUrl ?? ios ?? (app.androidPackage ? `https://play.google.com/store/apps/details?id=${encodeURIComponent(app.androidPackage)}` : null);
    },

    /** Universal links: every app on this server with a team id and bundle id claims /l/*. */
    async appleAppSiteAssociation() {
      const rows = await db.select().from(t.apps);
      const appIDs = rows.filter((a) => a.iosTeamId && a.iosBundleId).map((a) => `${a.iosTeamId}.${a.iosBundleId}`);
      return { applinks: { details: appIDs.length ? [{ appIDs, components: [{ '/': '/l/*' }] }] : [] } };
    },

    async assetLinks() {
      const rows = await db.select().from(t.apps);
      return rows
        .filter((a) => a.androidPackage && a.androidCertSha256.length)
        .map((a) => ({
          relation: ['delegate_permission/common.handle_all_urls'],
          target: { namespace: 'android_app', package_name: a.androidPackage, sha256_cert_fingerprints: a.androidCertSha256 },
        }));
    },

    async listLinks(actor: Actor, appId?: string) {
      requireScope(actor, 'apps:read');
      const where = [eq(t.links.workspaceId, actor.workspaceId)];
      if (appId) where.push(eq(t.links.appId, appId));
      const rows = await db.select().from(t.links).where(and(...where)).orderBy(desc(t.links.createdAt));
      return rows.filter((l) => canAccessApp(actor, l.appId)).map((l) => ({ ...l, url: `${ctx.publicUrl}/l/${l.slug}` }));
    },

    async createLink(actor: Actor, raw: unknown) {
      requireScope(actor, 'apps:write');
      const input = linkInput.parse(raw);
      const [app] = await db.select().from(t.apps).where(and(eq(t.apps.id, input.appId), eq(t.apps.workspaceId, actor.workspaceId)));
      if (!app || !canAccessApp(actor, app.id)) throw notFound('App');
      const slug = input.slug ?? randomBytes(5).toString('hex');
      const [row] = await db
        .insert(t.links)
        .values({ id: newId('lnk'), workspaceId: actor.workspaceId, appId: app.id, slug, name: input.name, source: slugify(input.source), campaign: input.campaign, deepLinkPath: input.deepLinkPath ?? null, fallbackUrl: input.fallbackUrl ?? null })
        .onConflictDoNothing()
        .returning();
      if (!row) throw conflict(`Slug "${slug}" is taken`);
      await audit.record(actor, 'link.created', { type: 'link', id: row.id }, { slug, source: row.source });
      return { ...row, url: `${ctx.publicUrl}/l/${row.slug}` };
    },

    async removeLink(actor: Actor, id: string) {
      requireScope(actor, 'apps:write');
      const [row] = await db.select().from(t.links).where(and(eq(t.links.id, id), eq(t.links.workspaceId, actor.workspaceId)));
      if (!row || !canAccessApp(actor, row.appId)) throw notFound('Link');
      await db.delete(t.links).where(eq(t.links.id, id));
      await audit.record(actor, 'link.deleted', { type: 'link', id });
    },

    /** SDK setup for an app: creates the ingest key on first use. `rotate` replaces it. */
    async sdkConfig(actor: Actor, appId: string, rotate = false) {
      requireScope(actor, rotate ? 'apps:write' : 'apps:read');
      const [app] = await db.select().from(t.apps).where(and(eq(t.apps.id, appId), eq(t.apps.workspaceId, actor.workspaceId)));
      if (!app || !canAccessApp(actor, app.id)) throw notFound('App');
      let key = app.ingestKey;
      if (!key || rotate) {
        if (!rotate) requireScope(actor, 'apps:write');
        key = `orbp_${randomBytes(18).toString('base64url')}`;
        await db.update(t.apps).set({ ingestKey: key }).where(eq(t.apps.id, app.id));
        await audit.record(actor, rotate ? 'sdk.key_rotated' : 'sdk.key_created', { type: 'app', id: app.id });
      }
      const host = new URL(ctx.publicUrl).host;
      return {
        ingestKey: key,
        endpoint: ctx.publicUrl,
        ios: {
          infoPlist: { NSAdvertisingAttributionReportEndpoint: `https://${host}` },
          associatedDomain: `applinks:${host}`,
          universalLinksReady: Boolean(app.iosTeamId && app.iosBundleId),
        },
        android: { appLinksReady: Boolean(app.androidPackage && app.androidCertSha256.length), intentFilterHost: host, pathPrefix: '/l/' },
      };
    },

    async installs(actor: Actor, appId: string, limit = 50) {
      requireScope(actor, 'metrics:read');
      if (!canAccessApp(actor, appId)) throw notFound('App');
      return db
        .select()
        .from(t.sdkInstalls)
        .where(and(eq(t.sdkInstalls.appId, appId), eq(t.sdkInstalls.workspaceId, actor.workspaceId)))
        .orderBy(desc(t.sdkInstalls.createdAt))
        .limit(Math.min(limit, 200));
    },
  };
}

