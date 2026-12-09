import type { AnyConnector } from '@orbitry/connector-sdk';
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

export type ConnectorRegistry = ReadonlyMap<string, AnyConnector>;

export function createRegistry(connectors: AnyConnector[]): ConnectorRegistry {
  const map = new Map<string, AnyConnector>();
  for (const c of connectors) {
    if (map.has(c.id)) throw new Error(`Duplicate connector id: ${c.id}`);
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
];

export const defaultRegistry = createRegistry(builtinConnectors);
