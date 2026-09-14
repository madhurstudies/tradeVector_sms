/**
 * Edge-safe Auth.js base config.
 *
 * Middleware runs on the Edge runtime, where argon2 (a native module) and the
 * Postgres driver cannot load. So the config is split: this half holds only
 * routing and token shape, and `lib/auth/index.ts` adds the Credentials
 * provider that actually touches the database.
 */

import type { NextAuthConfig } from 'next-auth';

/** Routes reachable without a session. */
export const PUBLIC_ROUTES = ['/login', '/register'] as const;

export const authConfig = {
  // Credentials providers require JWT sessions — there is no DB session row to
  // look up. This also means a page load costs zero database queries, which
  // matters on Neon's scale-to-zero free tier.
  session: { strategy: 'jwt', maxAge: 60 * 60 * 24 * 30 }, // 30 days

  pages: {
    signIn: '/login',
    error: '/login',
  },

  providers: [], // added in lib/auth/index.ts

  callbacks: {
    /** Put the user id and display name on the token so pages need no DB hit. */
    jwt({ token, user }) {
      if (user) {
        token.id = user.id as string;
        token.displayName = (user as { displayName?: string | null }).displayName ?? null;
      }
      return token;
    },

    session({ session, token }) {
      if (token.id) session.user.id = token.id as string;
      session.user.displayName = (token.displayName as string | null) ?? null;
      return session;
    },

    /** Used by middleware to gate routes. */
    authorized({ auth, request }) {
      const isLoggedIn = Boolean(auth?.user);
      const { pathname } = request.nextUrl;
      const isPublic = PUBLIC_ROUTES.some((r) => pathname.startsWith(r));

      if (isPublic) return true;
      return isLoggedIn;
    },
  },

  trustHost: true,
} satisfies NextAuthConfig;
