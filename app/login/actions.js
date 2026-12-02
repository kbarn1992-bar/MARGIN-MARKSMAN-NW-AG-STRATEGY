'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from '../../lib/runtime.js';
import { authenticate } from '../../lib/users.js';
import { startSession } from '../../lib/session.js';

// Slow down password guessing: 5 tries per address per 15 minutes (per server process).
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;

export async function signIn(_prev, formData) {
  const h = await headers();
  const ip = (h.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
  const now = Date.now();
  const rec = attempts.get(ip) || { n: 0, since: now };
  if (now - rec.since > WINDOW_MS) Object.assign(rec, { n: 0, since: now });
  if (rec.n >= 5) return { error: 'Too many tries. Wait 15 minutes and try again.' };

  if (!process.env.SESSION_SECRET) {
    return { error: 'This install isn’t set up yet. Run `npm run setup` on the server first.' };
  }
  const user = await authenticate(db(), process.env, formData.get('username'), formData.get('password'));
  if (!user) {
    rec.n++;
    attempts.set(ip, rec);
    return { error: 'That username or password isn’t right.' };
  }
  attempts.delete(ip);
  await startSession(user);
  redirect(user.mustChange ? '/account?msg=' + encodeURIComponent('Welcome. Please set your own password.') : '/');
}
