import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkConnector, type AnyConnector } from '@orbitry/connector-sdk';
import { metaAds } from '@orbitry/connector-meta-ads';
import { googleAds } from '@orbitry/connector-google-ads';
import { appleAds } from '@orbitry/connector-apple-ads';
import { appStoreConnect } from '@orbitry/connector-app-store-connect';
import { googlePlay } from '@orbitry/connector-google-play';
import { tiktokAds } from '@orbitry/connector-tiktok-ads';
import { appsflyer } from '@orbitry/connector-appsflyer';
import { revenuecat } from '@orbitry/connector-revenuecat';
import { youtube } from '@orbitry/connector-youtube';
import { instagram } from '@orbitry/connector-instagram';
import { tiktokContent } from '@orbitry/connector-tiktok-content';
import { postiz } from '@orbitry/connector-postiz';
import { adjust } from '@orbitry/connector-adjust';
import { posthog } from '@orbitry/connector-posthog';
import { amplitude } from '@orbitry/connector-amplitude';
import { ga4 } from '@orbitry/connector-ga4';
import { sandbox } from '@orbitry/connector-sandbox';
import { metaAdLibrary } from '@orbitry/connector-meta-ad-library';
import { tiktokAdLibrary } from '@orbitry/connector-tiktok-ad-library';
import { applovinMax } from '@orbitry/connector-applovin-max';
import { applovinAds } from '@orbitry/connector-applovin-ads';
import { admob } from '@orbitry/connector-admob';
import { unityAds } from '@orbitry/connector-unity-ads';
import { snapchatAds } from '@orbitry/connector-snapchat-ads';
import { adapty } from '@orbitry/connector-adapty';
import { mixpanel } from '@orbitry/connector-mixpanel';
import { stripe } from '@orbitry/connector-stripe';
import { hardal } from '@orbitry/connector-hardal';
import { custom } from '@orbitry/connector-custom';

export type ConnectorRegistry = ReadonlyMap<string, AnyConnector>;

export function createRegistry(connectors: AnyConnector[]): ConnectorRegistry {
  const map = new Map<string, AnyConnector>();
  for (const c of connectors) {
    if (map.has(c.id)) throw new Error(`Duplicate connector id: ${c.id} (from ${sources.get(c) ?? 'builtin'}); pick another id`);
    map.set(c.id, c);
  }
  return map;
}

/** Connectors shipped in this repository. Add new ones here. */
export const builtinConnectors: AnyConnector[] = [
  revenuecat as unknown as AnyConnector,
  metaAds as unknown as AnyConnector,
  googleAds as unknown as AnyConnector,
  appleAds as unknown as AnyConnector,
  appStoreConnect as unknown as AnyConnector,
  googlePlay as unknown as AnyConnector,
  tiktokAds as unknown as AnyConnector,
  appsflyer as unknown as AnyConnector,
  youtube as unknown as AnyConnector,
  instagram as unknown as AnyConnector,
  tiktokContent as unknown as AnyConnector,
  postiz as unknown as AnyConnector,
  adjust as unknown as AnyConnector,
  posthog as unknown as AnyConnector,
  amplitude as unknown as AnyConnector,
  ga4 as unknown as AnyConnector,
  sandbox as unknown as AnyConnector,
  metaAdLibrary as unknown as AnyConnector,
  tiktokAdLibrary as unknown as AnyConnector,
  applovinMax as unknown as AnyConnector,
  applovinAds as unknown as AnyConnector,
  admob as unknown as AnyConnector,
  unityAds as unknown as AnyConnector,
  snapchatAds as unknown as AnyConnector,
  adapty as unknown as AnyConnector,
  mixpanel as unknown as AnyConnector,
  stripe as unknown as AnyConnector,
  hardal as unknown as AnyConnector,
  custom as unknown as AnyConnector,
];

export const defaultRegistry = createRegistry(builtinConnectors);

export interface LoadedConnector {
  connector: AnyConnector;
  /** 'builtin' or the import specifier it came from (npm package or path). */
  source: string;
}

const sources = new WeakMap<AnyConnector, string>();
/** Where a connector came from: 'builtin' or its package/path. */
export const connectorSource = (c: AnyConnector) => sources.get(c) ?? 'builtin';

/**
 * Load community connectors (npm packages or paths) next to the built-in ones.
 * Every export that looks like a connector is checked with `checkConnector`; a bad one fails boot
 * with a readable message instead of breaking at sync time.
 */
export async function loadRegistry(
  specs: string[],
  importer: (spec: string) => Promise<Record<string, unknown>> = (s) =>
    // Paths resolve from the working directory; anything else is a package name.
    import(/^(.{1,2}[\/]|[\/]|[A-Za-z]:[\/])/.test(s) ? pathToFileURL(resolve(s)).href : s),
): Promise<ConnectorRegistry> {
  const all: AnyConnector[] = [...builtinConnectors];
  for (const spec of specs.map((s) => s.trim()).filter(Boolean)) {
    let mod: Record<string, unknown>;
    try {
      mod = await importer(spec);
    } catch (err) {
      throw new Error(`Could not load connector package "${spec}": ${(err as Error).message}`);
    }
    const found = Object.values(mod).filter((v) => !!v && typeof v === 'object' && 'id' in v && 'credentialsSchema' in v);
    if (!found.length) throw new Error(`"${spec}" exports no connector (export the result of defineConnector)`);
    for (const c of new Set(found) as Set<AnyConnector>) {
      const problems = checkConnector(c);
      if (problems.length) throw new Error(`Connector "${String(c.id)}" from "${spec}" is invalid:\n- ${problems.join('\n- ')}`);
      sources.set(c, spec);
      all.push(c);
    }
  }
  return createRegistry(all);
}
