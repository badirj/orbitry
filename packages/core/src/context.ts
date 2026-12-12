import type { Logger } from '@orbitry/connector-sdk';
import type { Database } from '@orbitry/db';
import type { ConnectorRegistry } from '@orbitry/registry';
import type { SecretBox } from './crypto';
import type { Storage } from './storage';
import type { AiProvider } from './ai';
import type { VideoRenderer } from './video';
import type { Mailer } from './email';
import type { StripeBillingConfig } from './services/billing';

export interface CoreContext {
  db: Database;
  box: SecretBox;
  registry: ConnectorRegistry;
  logger: Logger;
  fetch: typeof fetch;
  /** fetch for connectors: blocks private hosts unless allowed. */
  connectorFetch: typeof fetch;
  publicUrl: string;
  allowSignup: boolean;
  /** One-click sign-in as a shared demo user. Development only: never on in production. */
  demoLogin: boolean;
  storage: Storage;
  /** Largest accepted upload in bytes. */
  maxUploadBytes: number;
  /** Optional video engine (e.g. @orbitry/video). */
  videoRenderer: VideoRenderer | null;
  /** The assistant's model (null: AI features off). */
  ai: AiProvider | null;
  /** Where people open the dashboard (links in emails, redirects after sign-in). */
  appUrl: string;
  /** The hosted service: open sign-up, plans and their limits. Self-hosted: false. */
  cloud: boolean;
  mailer: Mailer;
  /** Stripe subscriptions (null: no billing on this server). */
  billing: StripeBillingConfig | null;
  /** "Continue with Google" (null: off). */
  google: { clientId: string; clientSecret: string } | null;
}

export const consoleLogger: Logger = {
  info: (msg, data) => console.log(JSON.stringify({ level: 'info', msg, ...data })),
  warn: (msg, data) => console.warn(JSON.stringify({ level: 'warn', msg, ...data })),
  error: (msg, data) => console.error(JSON.stringify({ level: 'error', msg, ...data })),
};

export const silentLogger: Logger = { info() {}, warn() {}, error() {} };
