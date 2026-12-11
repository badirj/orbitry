import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'; // Crockford base32, lower case

export function randomString(length: number): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i]! % 32];
  return out;
}

export type IdPrefix = 'usr' | 'ws' | 'app' | 'con' | 'key' | 'met' | 'evt' | 'aud' | 'cmp' | 'inv' | 'act' | 'rul' | 'rev' | 'ast' | 'pst' | 'ptg' | 'vid' | 'ins' | 'skn' | 'lnk' | 'idk' | 'cmt' | 'cpt' | 'cad' | 'kw' | 'sev' | 'isg' | 'rpt' | 'gol';

/** Prefixed, sortable-enough ids: `app_k3j9...`. */
export function newId(prefix: IdPrefix): string {
  return `${prefix}_${randomString(20)}`;
}
