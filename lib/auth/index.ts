/**
 * Full Auth.js instance (Node runtime only).
 *
 * DECISIONS #5: Auth.js v5, credentials provider, argon2id.
 */

import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { eq, sql as raw } from 'drizzle-orm';

import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { env } from '@/lib/env';
import { clock } from '@/lib/time';
import { authConfig } from './config';
import { verifyPassword } from './password';
import { loginSchema } from './validation';

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  secret: env.AUTH_SECRET,
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const { email, password } = parsed.data;

        const [user] = await db
          .select()
          .from(users)
          .where(eq(raw`lower(${users.email})`, email))
          .limit(1);

        // Hash even when the user does not exist, so a missing account and a
        // wrong password take the same time and cannot be told apart by timing.
        const storedHash = user?.passwordHash ?? DUMMY_HASH;
        const ok = await verifyPassword(storedHash, password);

        if (!ok || !user) return null;

        await db
          .update(users)
          .set({ lastLoginAt: clock.now() })
          .where(eq(users.id, user.id));

        return {
          id: user.id,
          email: user.email,
          name: user.displayName,
          displayName: user.displayName,
        };
      },
    }),
  ],
});

/**
 * A real argon2id hash of a random string. Verifying against it burns the same
 * CPU as a genuine check, which is the point.
 */
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Qq3kZ9kZ2f4Xk5rN8eVv0m1sP3jR7tYuIoPaSdFgHjE';
