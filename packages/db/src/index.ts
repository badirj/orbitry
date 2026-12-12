import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  const release = dataDir.startsWith('memory://') ? () => {} : lockDataDir(dataDir);
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  return {
    // Both drivers expose the same query builder; the cast keeps one Database type for services.
    db: db as unknown as Database,
    kind: 'pglite',
    migrate: () => migratePglite(db, { migrationsFolder }),
    close: async () => {
      await client.close();
      release();
    },
  };
}

/**
 * PGlite is single-process: two processes writing one data dir corrupt it (a second dev server,
 * or a watcher restarting while the old process still runs). A pid lock file refuses the second one.
 */
function lockDataDir(dataDir: string): () => void {
  mkdirSync(dataDir, { recursive: true });
  const lock = `${dataDir}.lock`;
  let holder = 0;
  try {
    holder = Number(readFileSync(lock, 'utf8')) || 0;
  } catch {
    /* no lock yet */
  }
  if (holder && holder !== process.pid && alive(holder)) {
    throw new Error(
      `The database in ${dataDir} is in use by process ${holder}. Stop that Orbitry server first: two processes writing one PGlite database corrupt it.`,
    );
  }
  writeFileSync(lock, String(process.pid));
  const release = () => {
    try {
      if (Number(readFileSync(lock, 'utf8')) === process.pid) rmSync(lock);
    } catch {
      /* already gone */
    }
  };
  process.once('exit', release);
  return release;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
