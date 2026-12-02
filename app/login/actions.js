'use server';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, SESSION_TTL, createSession, verifyPassword } from '../../lib/security.js';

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

  if (!process.env.ADMIN_PASSWORD_HASH || !process.env.SESSION_SECRET) {
    return { error: 'This install isn’t set up yet. Run `npm run setup` on the server first.' };
  }
  if (!verifyPassword(String(formData.get('password') || ''), process.env.ADMIN_PASSWORD_HASH)) {
    rec.n++;
    attempts.set(ip, rec);
    return { error: 'That password isn’t right.' };
  }
  attempts.delete(ip);
  (await cookies()).set(SESSION_COOKIE, createSession(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL,
  });
  redirect('/');
}
