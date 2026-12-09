import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

/** Where uploaded media lives. Local disk by default; S3-compatible stores can implement the same interface. */
export interface Storage {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
}

export function diskStorage(dir: string): Storage {
  const root = resolve(dir);
  const path = (key: string) => {
    const p = resolve(root, key);
    if (!p.startsWith(root + sep)) throw new Error('Invalid storage key');
    return p;
  };
  return {
    async put(key, bytes) {
      const p = path(key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, bytes);
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(path(key)));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw err;
      }
    },
    async remove(key) {
      await rm(path(key), { force: true });
    },
  };
}

export function memoryStorage(): Storage {
  const m = new Map<string, Uint8Array>();
  return {
    async put(k, b) {
      m.set(k, b);
    },
    async get(k) {
      return m.get(k) ?? null;
    },
    async remove(k) {
      m.delete(k);
    },
  };
}
