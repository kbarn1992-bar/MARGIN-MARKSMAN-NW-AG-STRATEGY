import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../lib/storage/memory.js';
import { hashPassword } from '../lib/security.js';
import {
  UserError,
  authenticate,
  changeOwnPassword,
  createUser,
  listUsers,
  removeUser,
  resetPassword,
  sessionUser,
  updateUser,
} from '../lib/users.js';

const env = { ADMIN_PASSWORD_HASH: hashPassword('first-admin-pass') };

async function bootstrapped() {
  const store = createMemoryStore();
  const admin = await authenticate(store, env, 'admin', 'first-admin-pass');
  return { store, admin };
}

describe('users', () => {
  it('first sign-in uses the env password and creates the admin account', async () => {
    const store = createMemoryStore();
    expect(await authenticate(store, env, 'someone', 'first-admin-pass')).toBeNull();
    expect(await authenticate(store, env, 'admin', 'wrong-password')).toBeNull();
    const admin = await authenticate(store, env, 'Admin', 'first-admin-pass');
    expect(admin).toMatchObject({ username: 'admin', role: 'admin', mustChange: true, sv: 1 });
    expect(admin.passwordHash).toBeUndefined();
    expect((await listUsers(store)).length).toBe(1);
  });

  it('changing your password retires the env password and older sessions', async () => {
    const { store, admin } = await bootstrapped();
    await expect(
      changeOwnPassword(store, admin.id, { current: 'nope', next: 'brand-new-pass', confirm: 'brand-new-pass' }),
    ).rejects.toThrow(UserError);
    await expect(
      changeOwnPassword(store, admin.id, { current: 'first-admin-pass', next: 'brand-new-pass', confirm: 'different-pass' }),
    ).rejects.toThrow(/match/);
    const updated = await changeOwnPassword(store, admin.id, {
      current: 'first-admin-pass',
      next: 'brand-new-pass',
      confirm: 'brand-new-pass',
    });
    expect(updated).toMatchObject({ sv: 2, mustChange: false });
    expect(await authenticate(store, env, 'admin', 'first-admin-pass')).toBeNull();
    expect(await authenticate(store, env, 'admin', 'brand-new-pass')).toMatchObject({ username: 'admin' });
    expect(await sessionUser(store, { uid: admin.id, sv: 1 })).toBeNull();
    expect(await sessionUser(store, { uid: admin.id, sv: 2 })).toMatchObject({ username: 'admin' });
  });

  it('admins add, change, turn off, reset and remove other users', async () => {
    const { store, admin } = await bootstrapped();
    await expect(createUser(store, { username: 'x', role: 'staff', password: 'long-enough-1' })).rejects.toThrow(/Usernames/);
    await expect(createUser(store, { username: 'jo', role: 'owner', password: 'long-enough-1' })).rejects.toThrow(/role/);
    await expect(createUser(store, { username: 'jo', role: 'staff', password: 'short' })).rejects.toThrow(UserError);
    const jo = await createUser(store, { username: 'Jo.Smith', name: 'Jo', role: 'staff', password: 'temporary-pass' });
    expect(jo.username).toBe('jo.smith');
    await expect(createUser(store, { username: 'jo.smith', role: 'staff', password: 'temporary-pass' })).rejects.toThrow(/already/);

    const joSession = await authenticate(store, env, 'jo.smith', 'temporary-pass');
    expect(joSession).toMatchObject({ role: 'staff', mustChange: true });

    await updateUser(store, admin.id, jo.id, { role: 'admin' });
    expect(await sessionUser(store, { uid: jo.id, sv: joSession.sv })).toBeNull(); // role change signs them out

    await updateUser(store, admin.id, jo.id, { disabled: true });
    expect(await authenticate(store, env, 'jo.smith', 'temporary-pass')).toBeNull();
    await updateUser(store, admin.id, jo.id, { disabled: false });

    await resetPassword(store, admin.id, jo.id, 'another-temp-pass');
    expect(await authenticate(store, env, 'jo.smith', 'temporary-pass')).toBeNull();
    expect(await authenticate(store, env, 'jo.smith', 'another-temp-pass')).toMatchObject({ mustChange: true });

    await expect(updateUser(store, admin.id, admin.id, { role: 'staff' })).rejects.toThrow(/own/);
    await expect(removeUser(store, admin.id, admin.id)).rejects.toThrow(/own/);
    await removeUser(store, admin.id, jo.id);
    expect((await listUsers(store)).map((u) => u.username)).toEqual(['admin']);
  });
});
