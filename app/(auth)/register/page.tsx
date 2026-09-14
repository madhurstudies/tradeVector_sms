import type { Metadata } from 'next';

import { RegisterForm } from '@/components/auth/auth-form';
import { registerAction } from '@/lib/auth/actions';

export const metadata: Metadata = { title: 'Create account' };

export default function RegisterPage() {
  return <RegisterForm action={registerAction} />;
}
