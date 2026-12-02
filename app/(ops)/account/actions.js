'use server';
import { redirect } from 'next/navigation';
import { db } from '../../../lib/runtime.js';
import { requireOperator, startSession } from '../../../lib/session.js';
import { UserError, changeOwnPassword } from '../../../lib/users.js';

const back = (key, msg) => redirect(`/account?${key}=${encodeURIComponent(msg)}`);

export async function changePasswordAction(fd) {
  const me = await requireOperator();
  let updated;
  try {
    updated = await changeOwnPassword(db(), me.id, {
      current: String(fd.get('current') || ''),
      next: String(fd.get('next') || ''),
      confirm: String(fd.get('confirm') || ''),
    });
  } catch (error) {
    if (error instanceof UserError) back('err', error.message);
    throw error;
  }
  await startSession(updated); // keeps this browser signed in; other sessions are signed out
  back('msg', 'Password changed. Any other signed-in devices were signed out.');
}
