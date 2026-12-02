// Password hashing and signed operator session cookies.
// Node's crypto only; no secrets are ever sent to the browser.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function randomSecret(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

// Format: scrypt$<salt>$<hash>
export function hashPassword(password) {
  if (!password || password.length < 10) throw new Error('Use a password of at least 10 characters.');
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${b64url(salt)}$${b64url(hash)}`;
}

export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !salt || !hash || !password) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = scryptSync(password, Buffer.from(salt, 'base64url'), expected.length);
  return timingSafeEqual(actual, expected);
}

function requireSecret(secret, name) {
  if (!secret || secret.length < 24) throw new Error(`${name} is missing or too short. Run \`npm run setup\`.`);
  return secret;
}

function sign(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function signToken(data, secret, { ttlSeconds } = {}) {
  requireSecret(secret, 'Signing secret');
  const body = { ...data, ...(ttlSeconds ? { exp: Math.floor(Date.now() / 1000) + ttlSeconds } : {}) };
  const payload = b64url(JSON.stringify(body));
  return `${payload}.${sign(payload, secret)}`;
}

export function verifyToken(token, secret, now = Date.now()) {
  if (!secret || typeof token !== 'string') return null;
  const [payload, mac] = token.split('.');
  if (!payload || !mac || !safeEqual(sign(payload, secret), mac)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.exp && data.exp * 1000 < now) return null;
    return data;
  } catch {
    return null;
  }
}

export const SESSION_COOKIE = 'mm_session';
export const SESSION_TTL = 60 * 60 * 12;

// A session names the user and their session version; changing a password or disabling a
// user bumps the version, which signs out every older session for that user.
export function createSession(env = process.env, { uid, sv } = {}) {
  if (!uid) throw new Error('A session needs a user.');
  return signToken({ role: 'operator', uid, sv: sv || 1 }, requireSecret(env.SESSION_SECRET, 'SESSION_SECRET'), {
    ttlSeconds: SESSION_TTL,
  });
}

export function readSession(token, env = process.env) {
  const data = verifyToken(token, env.SESSION_SECRET);
  return data?.role === 'operator' && data.uid ? data : null;
}
