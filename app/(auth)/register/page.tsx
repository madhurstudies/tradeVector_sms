import type { Metadata } from 'next';
import Link from 'next/link';

import { RegisterForm } from '@/components/auth/auth-form';
import { registerAction } from '@/lib/auth/actions';
import { signupPolicy } from '@/lib/env';

export const metadata: Metadata = { title: 'Create account' };

export default function RegisterPage() {
  const policy = signupPolicy();

  if (policy === 'closed') {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-lg font-semibold tracking-tight">Registration is closed</h1>
        <p className="text-xs text-muted">
          TradeVector is a personal, single-user paper-trading tool. It serves delayed
          exchange data for one person&apos;s own use and is not open for public sign-up.
        </p>
        <p className="text-center text-xs text-muted">
          Already have an account?{' '}
          <Link href="/login" className="text-buy hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  return <RegisterForm action={registerAction} inviteRequired={policy === 'invite'} />;
}
