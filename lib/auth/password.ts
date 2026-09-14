/**
 * Password hashing — argon2id (DECISIONS #5).
 *
 * Parameters follow the OWASP Password Storage Cheat Sheet's argon2id baseline:
 * 19 MiB memory, 2 iterations, 1 degree of parallelism. That fits inside a
 * Vercel Hobby function's memory and hashes in well under the 10 s timeout.
 *
 * `@node-rs/argon2` is a native module, so this file must only be imported from
 * Node-runtime code — never from middleware or an Edge route.
 */

import { hash, verify, type Algorithm } from '@node-rs/argon2';

/**
 * `Algorithm` is an ambient const enum, which `isolatedModules` forbids reading
 * at a value position — so Argon2id is spelled as its numeric member, 2.
 */
const ARGON2ID = 2 satisfies Algorithm;

const OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456, // KiB → 19 MiB
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, OPTIONS);
}

/**
 * Verify a password against a stored hash.
 *
 * Returns false rather than throwing on a malformed hash, so a corrupted row
 * fails the login instead of leaking a stack trace to the client.
 */
export async function verifyPassword(storedHash: string, plain: string): Promise<boolean> {
  try {
    return await verify(storedHash, plain, OPTIONS);
  } catch {
    return false;
  }
}
