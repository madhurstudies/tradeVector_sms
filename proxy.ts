/**
 * Route gating (Next 16's `proxy.ts`, formerly `middleware.ts`).
 *
 * Runs on the Node.js runtime — Next 16 does not support Edge here — but
 * "proxy is meant to be invoked separately of your render code; you should not
 * rely on shared modules or globals" (Next docs, proxy.md). So it uses the
 * lightweight half of the Auth.js config (`lib/auth/config.ts`) and never
 * touches the database or the dev-tools state.
 *
 * In development the gate is off entirely: the dev tools can switch the active
 * user at runtime through state this file cannot see, and every page already
 * calls `requireUser()`, which redirects to /login on its own. Nothing is left
 * unprotected — the check just happens one layer down.
 */

import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';

import { authConfig, PUBLIC_ROUTES } from '@/lib/auth/config';

const { auth } = NextAuth(authConfig);

export default auth((request) => {
  if (process.env.NODE_ENV !== 'production') {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_ROUTES.some((r) => pathname.startsWith(r));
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
  //
  // `dev` is outside it too, for a different reason: it has its own gate
  // (`notFound()` in app/dev/layout.tsx and a 404 in the API route) which is
  // stricter than this one — a real 404 in production rather than a redirect
  // to /login that hints the route exists.
  //
  // `api/export` answers 401 itself: a download link that redirected to
  // /login would save the login page as "trades.csv"; `api/candles` likewise,
  // so the chart shows "sign in" rather than choking on HTML. `offline` is static and
  // holds no data; the service worker caches it at install, and a redirect
  // would cache the login page in its place.
  //
  // `icon.png` / `apple-icon.png` are the app-router icon routes (they carry a
  // cache-busting query string); a tab icon that redirects to /login is a tab
  // with no icon.
  matcher: [
    '/((?!api/auth|api/health|api/export|api/candles|dev|offline|_next/static|_next/image|icons|icon.png|apple-icon.png|favicon.ico|manifest.webmanifest|sw.js).*)',
  ],
};
