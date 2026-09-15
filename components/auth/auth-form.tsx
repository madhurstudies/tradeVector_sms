'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { Button, Field, Input } from '@/components/ui/primitives';
import { EMPTY_FORM_STATE, type FormState } from '@/lib/auth/form-state';

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="w-full">
      {pending ? pendingLabel : label}
    </Button>
  );
}

function ErrorBanner({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-sm border border-loss/40 bg-loss/10 px-3 py-2 text-xs text-loss"
    >
      {message}
    </p>
  );
}

export function LoginForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, EMPTY_FORM_STATE);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold tracking-tight">Sign in</h1>
        <p className="text-xs text-muted">Your trading record is private to this account.</p>
      </div>

      <form action={formAction} className="flex flex-col gap-4" noValidate>
        <ErrorBanner message={state.message} />

        <Field label="Email" htmlFor="email" error={state.errors?.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={state.values?.email ?? ''}
            aria-invalid={Boolean(state.errors?.email)}
            required
          />
        </Field>

        <Field label="Password" htmlFor="password" error={state.errors?.password}>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={Boolean(state.errors?.password)}
            required
          />
        </Field>

        <SubmitButton label="Sign in" pendingLabel="Signing in…" />
      </form>

      <p className="text-center text-xs text-muted">
        No account?{' '}
        <Link href="/register" className="text-buy hover:underline">
          Create one
        </Link>
      </p>
    </div>
  );
}

export function RegisterForm({ action, inviteRequired = false }: { action: Action; inviteRequired?: boolean }) {
  const [state, formAction] = useActionState(action, EMPTY_FORM_STATE);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold tracking-tight">Create your account</h1>
        <p className="text-xs text-muted">
          You start with ₹0. Add virtual funds once you are in.
        </p>
      </div>

      <form action={formAction} className="flex flex-col gap-4" noValidate>
        <ErrorBanner message={state.message} />

        <Field label="Name" htmlFor="displayName" error={state.errors?.displayName}>
          <Input
            id="displayName"
            name="displayName"
            autoComplete="name"
            defaultValue={state.values?.displayName ?? ''}
            aria-invalid={Boolean(state.errors?.displayName)}
            required
          />
        </Field>

        <Field label="Email" htmlFor="email" error={state.errors?.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={state.values?.email ?? ''}
            aria-invalid={Boolean(state.errors?.email)}
            required
          />
        </Field>

        <Field
          label="Password"
          htmlFor="password"
          error={state.errors?.password}
          hint="At least 12 characters. A passphrase is easier to remember and harder to guess."
        >
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(state.errors?.password)}
            required
          />
        </Field>

        <Field
          label="Confirm password"
          htmlFor="confirmPassword"
          error={state.errors?.confirmPassword}
        >
          <Input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            aria-invalid={Boolean(state.errors?.confirmPassword)}
            required
          />
        </Field>

        {inviteRequired ? (
          <Field
            label="Invite code"
            htmlFor="inviteCode"
            error={state.errors?.inviteCode}
            hint="This is a personal tool. Ask the owner for a code."
          >
            <Input
              id="inviteCode"
              name="inviteCode"
              autoComplete="off"
              aria-invalid={Boolean(state.errors?.inviteCode)}
              required
            />
          </Field>
        ) : null}

        <SubmitButton label="Create account" pendingLabel="Creating…" />
      </form>

      <p className="text-center text-xs text-muted">
        Already registered?{' '}
        <Link href="/login" className="text-buy hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
