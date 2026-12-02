'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { db } from '../../../lib/runtime.js';
import { requireAdmin } from '../../../lib/session.js';
import { UserError, createUser, removeUser, resetPassword, updateUser } from '../../../lib/users.js';

const back = (key, msg) => redirect(`/users?${key}=${encodeURIComponent(msg)}`);

async function run(fn) {
  const me = await requireAdmin();
  let msg;
  try {
    msg = await fn(db(), me);
  } catch (error) {
    if (error instanceof UserError) back('err', error.message);
    throw error;
  }
  revalidatePath('/users');
  back('msg', msg);
}

const id = (fd) => String(fd.get('id') || '');

export async function addUserAction(fd) {
  await run(async (s) => {
    const u = await createUser(s, {
      username: fd.get('username'),
      name: fd.get('name'),
      role: fd.get('role'),
      password: fd.get('password'),
    });
    return `${u.username} can now sign in with the temporary password. They’ll be asked to set their own.`;
  });
}

export async function saveUserAction(fd) {
  await run(async (s, me) => {
    const u = await updateUser(s, me.id, id(fd), { name: fd.get('name') ?? undefined, role: fd.get('role') ?? undefined });
    return `Saved ${u.username}.`;
  });
}

export async function setDisabledAction(fd) {
  const disabled = fd.get('disabled') === 'true';
  await run(async (s, me) => {
    const u = await updateUser(s, me.id, id(fd), { disabled });
    return disabled ? `${u.username} is turned off and was signed out.` : `${u.username} can sign in again.`;
  });
}

export async function resetPasswordAction(fd) {
  await run(async (s, me) => {
    const u = await resetPassword(s, me.id, id(fd), String(fd.get('password') || ''));
    return `New temporary password set for ${u.username}. They were signed out and will be asked to change it.`;
  });
}

export async function removeUserAction(fd) {
  await run(async (s, me) => {
    if (fd.get('confirm') !== 'on') throw new UserError('Tick the box to confirm removing a user.');
    await removeUser(s, me.id, id(fd));
    return 'User removed.';
  });
}
