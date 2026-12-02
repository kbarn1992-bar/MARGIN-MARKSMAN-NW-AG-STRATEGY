// Every page except sign-in and the vendor bid links needs an operator session.
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, readSession } from './lib/security.js';

const PUBLIC = [/^\/login$/, /^\/bid\/[A-Za-z0-9_-]+$/, /^\/api\/bid\/[A-Za-z0-9_-]+$/];

export function proxy(request) {
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC.some((re) => re.test(pathname));
  if (!isPublic && !readSession(request.cookies.get(SESSION_COOKIE)?.value)) {
    if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return NextResponse.redirect(url);
  }
  const res = NextResponse.next();
  res.headers.set('Cache-Control', 'private, no-store');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'no-referrer'); // bid codes never leak via Referer
  res.headers.set('X-Content-Type-Options', 'nosniff');
  return res;
}

export const config = { matcher: ['/((?!_next/|favicon.ico|brand/).*)'] };
