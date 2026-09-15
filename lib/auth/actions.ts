'use server';

/**
 * Auth server actions (Style: Server Actions over API routes).
 */

import { timingSafeEqual } from 'node:crypto';

import { AuthError } from 'next-auth';
import { isRedirectError } from 'next/dist/client/components/redirect-error';

import { createUser, emailExists } from '@/lib/db/queries/users';
import { env, signupPolicy } from '@/lib/env';
import type { FormState } from './form-state';
import { signIn, signOut } from './index';
import { hashPassword } from './password';
import { fieldErrors, loginSchema, registerSchema } from './validation';

/** Constant-time string comparison so the invite code cannot be guessed a character at a time. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export async function registerAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const raw = {
    email: String(formData.get('email') ?? ''),
    displayName: String(formData.get('displayName') ?? ''),
    password: String(formData.get('password') ?? ''),
    confirmPassword: String(formData.get('confirmPassword') ?? ''),
    inviteCode: String(formData.get('inviteCode') ?? ''),
  };

  const echo = { email: raw.email, displayName: raw.displayName };

  // Enforced here, not only on the page: the page can be bypassed, this cannot.
  const policy = signupPolicy();
  if (policy === 'closed') {
    return { ok: false, message: 'Registration is closed. This is a personal, single-user tool.', values: echo };
  }
  if (policy === 'invite' && !safeEqual(raw.inviteCode.trim(), env.SIGNUP_INVITE_CODE ?? '')) {
    return { ok: false, errors: { inviteCode: 'Invite code is not valid' }, values: echo };
  }

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: fieldErrors(parsed.error), values: echo };
  }

  const { email, displayName, password } = parsed.data;

  if (await emailExists(email)) {
    return {
      ok: false,
      errors: { email: 'An account with this email already exists' },
      values: echo,
    };
  }

  try {
    const passwordHash = await hashPassword(password);
    await createUser({ email, displayName, passwordHash });
  } catch (error) {
    console.error('[register] failed to create user', error);
    return {
      ok: false,
      message: 'Could not create the account. Please try again.',
      values: echo,
    };
  }

  // signIn redirects on success, which throws a Next redirect error by design.
  await signIn('credentials', { email, password, redirectTo: '/dashboard' });
  return { ok: true };
}

export async function loginAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const raw = {
    email: String(formData.get('email') ?? ''),
    password: String(formData.get('password') ?? ''),
  };

  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: fieldErrors(parsed.error),
      values: { email: raw.email },
    };
  }

  try {
    await signIn('credentials', {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: '/dashboard',
    });
    return { ok: true };
  } catch (error) {
    if (isRedirectError(error)) throw error;

    if (error instanceof AuthError) {
      // Deliberately does not distinguish "no such account" from "wrong
      // password" — that difference is an account-enumeration oracle.
      return {
        ok: false,
        message: 'Incorrect email or password.',
        values: { email: raw.email },
      };
    }

    console.error('[login] unexpected error', error);
    return {
      ok: false,
      message: 'Something went wrong signing you in. Please try again.',
      values: { email: raw.email },
    };
  }
}

export async function logoutAction(): Promise<void> {
  await signOut({ redirectTo: '/login' });
}
