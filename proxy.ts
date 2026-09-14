/**
 * Route gating (Next 16's `proxy.ts`, formerly `middleware.ts`).
 *
 * Uses the Edge-safe half of the Auth.js config (lib/auth/config.ts) — the full
 * config pulls in argon2 and the Postgres driver, neither of which can load on
 * the Edge runtime.
 */

import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';

import { authConfig, PUBLIC_ROUTES } from '@/lib/auth/config';

const { auth } = NextAuth(authConfig);

export default auth((request) => {
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_ROUTES.some((r) => pathname.startsWith(r));

  // Seam 3: dev auto-login bypasses the gate entirely. `lib/env.ts` refuses to
  // boot if TV_DEV_USER is ever set in production, so this cannot leak.
  if (process.env.NODE_ENV !== 'production' && process.env.TV_DEV_USER) {
    return NextResponse.next();
  }

  const isLoggedIn = Boolean(request.auth?.user);

  if (!isLoggedIn && !isPublic) {
    const url = new URL('/login', request.nextUrl.origin);
    if (pathname !== '/') url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  if (isLoggedIn && isPublic) {
    return NextResponse.redirect(new URL('/dashboard', request.nextUrl.origin));
  }

  return NextResponse.next();
});

export const config = {
  // `api/health` is deliberately outside the gate: an uptime check, a Vercel
  // health probe, or you on a phone cannot present a session cookie. It exposes
  // no user data — only reachability, session state, and seed-leak counts.
  matcher: [
    '/((?!api/auth|api/health|_next/static|_next/image|icons|favicon.ico|manifest.webmanifest|sw.js).*)',
  ],
};
