import { describe, expect, it } from 'vitest';
import { createSession, hashPassword, readSession, signToken, verifyPassword, verifyToken } from '../lib/security.js';

const SECRET = 'x'.repeat(40);

describe('security', () => {
  it('hashes and verifies passwords', () => {
    const h = hashPassword('correct horse battery');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('correct horse battery', h)).toBe(true);
    expect(verifyPassword('wrong password!!', h)).toBe(false);
    expect(verifyPassword('anything', 'garbage')).toBe(false);
    expect(() => hashPassword('short')).toThrow();
  });

  it('signs tokens and rejects tampering and expiry', () => {
    const t = signToken({ role: 'operator' }, SECRET, { ttlSeconds: 60 });
    expect(verifyToken(t, SECRET).role).toBe('operator');
    const [p, mac] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ role: 'operator', exp: 9e9 })).toString('base64url');
    expect(verifyToken(`${forged}.${mac}`, SECRET)).toBeNull();
    expect(verifyToken(`${p}.${mac}`, 'y'.repeat(40))).toBeNull();
    expect(verifyToken(t, SECRET, Date.now() + 120_000)).toBeNull();
  });

  it('creates operator sessions only with a real secret', () => {
    const env = { SESSION_SECRET: SECRET };
    expect(readSession(createSession(env, { uid: 'u1', sv: 2 }), env)).toMatchObject({ role: 'operator', uid: 'u1', sv: 2 });
    expect(() => createSession({ SESSION_SECRET: 'short' }, { uid: 'u1' })).toThrow(/SESSION_SECRET/);
    expect(() => createSession(env)).toThrow(/user/);
    expect(readSession(signToken({ role: 'operator' }, SECRET), env)).toBeNull(); // old single-password cookies
    expect(readSession('nonsense', env)).toBeNull();
  });
});
