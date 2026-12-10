import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePg } from 'drizzle-orm/postgres-js';
import { migrate as migratePg } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from './schema';

export * as schema from './schema';
export { schema as tables };
export type { PostMetrics } from './schema';

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), '../migrations');

export type Database = ReturnType<typeof drizzlePg<typeof schema>>;

export interface DbHandle {
  db: Database;
  kind: 'postgres' | 'pglite';
  migrate(): Promise<void>;
  close(): Promise<void>;
}

export interface CreateDbOptions {
  /** Postgres URL. When empty, an embedded PGlite database is used. */
  url?: string | undefined;
  /** PGlite data dir. `memory://` for an in-memory database (tests). */
  dataDir?: string;
}

export function createDb(opts: CreateDbOptions = {}): DbHandle {
  if (opts.url) {
    const client = postgres(opts.url, { max: 10 });
    const db = drizzlePg(client, { schema });
    return {
      db,
      kind: 'postgres',
      migrate: () => migratePg(db, { migrationsFolder }),
      close: () => client.end(),
    };
  }
  const dataDir = opts.dataDir ?? resolve(process.cwd(), '.data/pglite');
  if (!dataDir.startsWith('memory://')) mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  return {
    // Both drivers expose the same query builder; the cast keeps one Database type for services.
    db: db as unknown as Database,
    kind: 'pglite',
    migrate: () => migratePglite(db, { migrationsFolder }),
    close: () => client.close(),
  };
}
