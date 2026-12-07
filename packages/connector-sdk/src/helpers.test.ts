import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { chunkRange, decodeText, eachDay, parseDelimited, signJwt, usdMultiplier } from './index';

describe('signJwt', () => {
  it('produces verifiable ES256 and RS256 tokens', () => {
    for (const [alg, pair] of [
      ['ES256', generateKeyPairSync('ec', { namedCurve: 'P-256' })],
      ['RS256', generateKeyPairSync('rsa', { modulusLength: 2048 })],
    ] as const) {
      const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      const jwt = signJwt({ alg, privateKey: pem.replace(/\n/g, '\\n'), payload: { iss: 'x' }, header: { kid: 'k1' } });
      // A key pasted into a single-line input loses its newlines entirely.
      expect(() => signJwt({ alg, privateKey: pem.replace(/\n/g, ''), payload: {} })).not.toThrow();
      const [h, p, sig] = jwt.split('.');
      expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toEqual({ alg, typ: 'JWT', kid: 'k1' });
      expect(JSON.parse(Buffer.from(p!, 'base64url').toString())).toEqual({ iss: 'x' });
      const ok = verify(
        'sha256',
        Buffer.from(`${h}.${p}`),
        alg === 'ES256' ? { key: pair.publicKey, dsaEncoding: 'ieee-p1363' } : pair.publicKey,
        Buffer.from(sig!, 'base64url'),
      );
      expect(ok).toBe(true);
    }
  });
});

describe('parseDelimited', () => {
  it('handles quotes, commas and CRLF', () => {
    expect(parseDelimited('a,b\r\n"x, y","he said ""hi"""\r\n1,2\n')).toEqual([
      { a: 'x, y', b: 'he said "hi"' },
      { a: '1', b: '2' },
    ]);
    expect(parseDelimited('A\tB\n1\t2', '\t')).toEqual([{ A: '1', B: '2' }]);
  });
});

describe('ranges and text', () => {
  it('chunks and enumerates days', () => {
    expect(chunkRange({ from: '2026-01-01', to: '2026-01-10' }, 4)).toEqual([
      { from: '2026-01-01', to: '2026-01-04' },
      { from: '2026-01-05', to: '2026-01-08' },
      { from: '2026-01-09', to: '2026-01-10' },
    ]);
    expect(eachDay({ from: '2026-02-27', to: '2026-03-01' })).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
  });

  it('decodes UTF-16LE exports', () => {
    const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Date,Installs', 'utf16le')]);
    expect(decodeText(bytes)).toBe('Date,Installs');
  });

  it('demands an explicit FX rate', () => {
    expect(usdMultiplier('usd', undefined, 'X')).toBe(1);
    expect(() => usdMultiplier('EUR', undefined, 'X')).toThrow(/fxRateToUsd/);
    expect(usdMultiplier('EUR', 1.1, 'X')).toBe(1.1);
  });
});
