import type { Logger } from '@orbitry/connector-sdk';
import type { Database } from '@orbitry/db';
import type { ConnectorRegistry } from '@orbitry/registry';
import type { SecretBox } from './crypto';
import type { Storage } from './storage';

export interface CoreContext {
  db: Database;
  box: SecretBox;
  registry: ConnectorRegistry;
  logger: Logger;
  fetch: typeof fetch;
  publicUrl: string;
  allowSignup: boolean;
  storage: Storage;
  /** Largest accepted upload in bytes. */
  maxUploadBytes: number;
}

export const consoleLogger: Logger = {
  info: (msg, data) => console.log(JSON.stringify({ level: 'info', msg, ...data })),
  warn: (msg, data) => console.warn(JSON.stringify({ level: 'warn', msg, ...data })),
  error: (msg, data) => console.error(JSON.stringify({ level: 'error', msg, ...data })),
};

export const silentLogger: Logger = { info() {}, warn() {}, error() {} };
