import type { Metadata } from 'next';

import { LoginForm } from '@/components/auth/auth-form';
import { loginAction } from '@/lib/auth/actions';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return <LoginForm action={loginAction} />;
}
