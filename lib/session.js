import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, SESSION_TTL, createSession, readSession } from './security.js';
import { sessionUser } from './users.js';
import { db } from './runtime.js';

// The signed-in user (id, username, name, role, mustChange, sv), or null.
export async function currentOperator() {
  const session = readSession((await cookies()).get(SESSION_COOKIE)?.value);
  return session ? sessionUser(db(), session) : null;
}

// Call at the top of every operator page and server action.
export async function requireOperator() {
  const user = await currentOperator();
  if (!user) redirect('/login');
  return user;
}

export async function requireAdmin() {
  const user = await requireOperator();
  if (user.role !== 'admin') redirect(`/?err=${encodeURIComponent('Only an admin can open that page.')}`);
  return user;
}

export async function startSession(user) {
  (await cookies()).set(SESSION_COOKIE, createSession(process.env, { uid: user.id, sv: user.sv }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL,
  });
}
