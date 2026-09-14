/**
 * Shared auth schemas (DECISIONS #6 — Zod, same schema client and server).
 */

import { z } from 'zod';

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .email('Enter a valid email address')
  .transform((v) => v.toLowerCase());

/**
 * Length over composition rules. A 12-character passphrase beats an
 * 8-character one with a symbol bolted on, and the rule people can actually
 * follow is the one that gets followed.
 */
export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters')
  .max(128, 'Password is too long');

export const registerSchema = z
  .object({
    email: emailSchema,
    displayName: z
      .string()
      .trim()
      .min(1, 'Name is required')
      .max(80, 'Name is too long'),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

/**
 * Login deliberately does NOT re-validate the email format — it only normalises
 * it for lookup. Two reasons:
 *
 *  - An account created under an older rule must still be able to sign in.
 *  - The fixture catalogue (Appendix D §D.6) uses unroutable `@local`
 *    addresses, which a standards-conformant check rejects. Those accounts
 *    exist precisely so you can exercise the login form.
 *
 * A wrong-looking email simply finds no user, which is the same answer a wrong
 * password gets.
 */
export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email is required')
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(1, 'Password is required'),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

/** Flatten a ZodError into { field: firstMessage } for form rendering. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && !out[key]) out[key] = issue.message;
  }
  return out;
}
