// App users: sign-in by username, two roles, passwords stored only as scrypt hashes.
// The first sign-in uses ADMIN_PASSWORD_HASH from the environment and creates the "admin"
// account from it; after that the environment password is no longer used.
import { hashPassword, verifyPassword } from './security.js';

export const ROLES = {
  admin: 'Admin: everything, including Setup and Users',
  staff: 'Staff: procurement, irrigation and the farm map',
};
export const BOOTSTRAP_USERNAME = 'admin';
const USERNAME_RE = /^[a-z0-9][a-z0-9._@+-]{1,63}$/;

export class UserError extends Error {}

export function cleanUsername(value) {
  const s = String(value || '')
    .trim()
    .toLowerCase();
  if (!USERNAME_RE.test(s)) throw new UserError('Usernames are 2 to 64 characters: letters, numbers and . _ @ + -');
  return s;
}

function cleanRole(role) {
  if (!(role in ROLES)) throw new UserError('Pick a role: admin or staff.');
  return role;
}

function newHash(password) {
  try {
    return hashPassword(String(password || ''));
  } catch (error) {
    throw new UserError(error.message);
  }
}

export const publicUser = (u) =>
  u && {
    id: u.id,
    username: u.username,
    name: u.name || '',
    role: u.role,
    disabled: Boolean(u.disabled),
    mustChange: Boolean(u.mustChange),
    lastSignIn: u.lastSignIn || null,
    createdAt: u.createdAt,
  };

export async function listUsers(store) {
  return (await store.list('users')).map(publicUser).sort((a, b) => a.username.localeCompare(b.username));
}

let dummyHash;
const burnTime = (password) => verifyPassword(password || 'x', (dummyHash ||= hashPassword('not-a-real-password')));

// Returns the signed-in user, or null for any wrong username/password.
export async function authenticate(store, env, username, password) {
  password = String(password || '');
  const users = await store.list('users');
  if (users.length === 0) {
    const uname =
      String(username || '')
        .trim()
        .toLowerCase() || BOOTSTRAP_USERNAME;
    if (uname !== BOOTSTRAP_USERNAME || !env.ADMIN_PASSWORD_HASH || !verifyPassword(password, env.ADMIN_PASSWORD_HASH)) return null;
    const first = await store.insert('users', {
      username: BOOTSTRAP_USERNAME,
      name: 'Administrator',
      role: 'admin',
      passwordHash: env.ADMIN_PASSWORD_HASH,
      sv: 1,
      mustChange: true,
      disabled: false,
      lastSignIn: new Date().toISOString(),
    });
    return sessionFields(first);
  }
  let uname;
  try {
    uname = cleanUsername(username);
  } catch {
    burnTime(password);
    return null;
  }
  const user = users.find((u) => u.username === uname);
  if (!user || user.disabled) {
    burnTime(password);
    return null;
  }
  if (!verifyPassword(password, user.passwordHash)) return null;
  return sessionFields(await store.update('users', user.id, { lastSignIn: new Date().toISOString() }));
}

// What a session cookie needs: the public user plus its session version.
const sessionFields = (u) => u && { ...publicUser(u), sv: u.sv || 1 };

// The user behind a verified session token, or null if they were removed, disabled or signed out.
export async function sessionUser(store, session) {
  if (!session?.uid) return null;
  const u = await store.get('users', session.uid);
  if (!u || u.disabled || (u.sv || 1) !== session.sv) return null;
  return sessionFields(u);
}

export async function changeOwnPassword(store, uid, { current, next, confirm }) {
  const u = await store.get('users', uid);
  if (!u) throw new UserError('Sign in again.');
  if (!verifyPassword(String(current || ''), u.passwordHash)) throw new UserError('Your current password isn’t right.');
  if (next !== confirm) throw new UserError('The new passwords don’t match.');
  if (next === current) throw new UserError('Pick a password you haven’t used here.');
  return sessionFields(await store.update('users', uid, { passwordHash: newHash(next), sv: (u.sv || 1) + 1, mustChange: false }));
}

export async function createUser(store, { username, name, role, password }) {
  const uname = cleanUsername(username);
  if ((await store.list('users', { where: { username: uname } })).length) throw new UserError(`${uname} already has an account.`);
  const user = await store.insert('users', {
    username: uname,
    name: String(name || '')
      .trim()
      .slice(0, 80),
    role: cleanRole(role),
    passwordHash: newHash(password),
    sv: 1,
    mustChange: true,
    disabled: false,
  });
  return publicUser(user);
}

async function otherUser(store, actorId, id) {
  if (id === actorId) throw new UserError('You can’t change your own role or access here. Ask another admin.');
  const u = await store.get('users', id);
  if (!u) throw new UserError('That user no longer exists.');
  return u;
}

export async function updateUser(store, actorId, id, { name, role, disabled }) {
  const u = await otherUser(store, actorId, id);
  const patch = {};
  if (name !== undefined) patch.name = String(name).trim().slice(0, 80);
  if (role !== undefined) patch.role = cleanRole(role);
  if (disabled !== undefined) patch.disabled = Boolean(disabled);
  if ((patch.role && patch.role !== u.role) || (patch.disabled && !u.disabled)) patch.sv = (u.sv || 1) + 1; // sign them out
  return publicUser(await store.update('users', id, patch));
}

export async function resetPassword(store, actorId, id, password) {
  const u = await otherUser(store, actorId, id);
  return publicUser(await store.update('users', id, { passwordHash: newHash(password), sv: (u.sv || 1) + 1, mustChange: true }));
}

export async function removeUser(store, actorId, id) {
  await otherUser(store, actorId, id);
  return store.remove('users', id);
}
