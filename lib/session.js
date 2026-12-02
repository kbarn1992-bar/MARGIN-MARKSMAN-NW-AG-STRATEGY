import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, readSession } from './security.js';

export async function currentOperator() {
  const store = await cookies();
  return readSession(store.get(SESSION_COOKIE)?.value);
}

// Call at the top of every operator page and server action.
export async function requireOperator() {
  const op = await currentOperator();
  if (!op) redirect('/login');
  return op;
}
