import { describe, expect, it } from 'vitest';
import { SecretBox, hashPassword, verifyPassword } from './crypto';

describe('SecretBox', () => {
  it('round-trips and detects tampering', () => {
    const box = new SecretBox('a'.repeat(64));
    const env = box.encryptJson({ token: 'secret' });
    expect(env).not.toContain('secret');
    expect(box.decryptJson(env)).toEqual({ token: 'secret' });
    const parts = env.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => box.decrypt(parts.join('.'))).toThrow();
    expect(() => new SecretBox('b'.repeat(64)).decrypt(env)).toThrow();
  });
});

describe('passwords', () => {
  it('verifies only the right password', async () => {
    const hash = await hashPassword('hunter2hunter2');
    expect(await verifyPassword('hunter2hunter2', hash)).toBe(true);
    expect(await verifyPassword('hunter3hunter3', hash)).toBe(false);
  });
});
