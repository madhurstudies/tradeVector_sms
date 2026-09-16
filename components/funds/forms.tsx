'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { Button, Field, Input } from '@/components/ui/primitives';
import { EMPTY_FORM_STATE, type FormState } from '@/lib/auth/form-state';

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

function Submit({ label, variant }: { label: string; variant: 'primary' | 'danger' }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} disabled={pending} className="w-full">
      {pending ? '…' : label}
    </Button>
  );
}

function MoneyForm({ action, kind }: { action: Action; kind: 'add' | 'withdraw' }) {
  const [state, formAction] = useActionState(action, EMPTY_FORM_STATE);
  const id = kind === 'add' ? 'deposit' : 'withdraw';

  return (
    <form action={formAction} className="flex flex-col gap-3" noValidate>
      {state.message ? (
        <p role="status" className={`rounded-sm border px-3 py-2 text-xs ${state.ok ? 'border-profit/40 text-profit' : 'border-loss/40 text-loss'}`}>
          {state.message}
        </p>
      ) : null}
      <Field label="Amount (₹)" htmlFor={`${id}-amount`} error={state.errors?.amount}>
        <Input
          id={`${id}-amount`}
          name="amount"
          inputMode="decimal"
          placeholder={kind === 'add' ? '5,00,000' : '10,000'}
          defaultValue={state.ok ? '' : state.values?.amount ?? ''}
          aria-invalid={Boolean(state.errors?.amount)}
          required
        />
      </Field>
      <Field label="Note (optional)" htmlFor={`${id}-note`}>
        <Input id={`${id}-note`} name="note" maxLength={120} defaultValue={state.ok ? '' : state.values?.note ?? ''} placeholder={kind === 'add' ? 'Monthly top-up' : 'Taking profit off the table'} />
      </Field>
      <Submit label={kind === 'add' ? 'Add funds' : 'Withdraw'} variant={kind === 'add' ? 'primary' : 'danger'} />
    </form>
  );
}

export function FundsForms({ depositAction, withdrawAction }: { depositAction: Action; withdrawAction: Action }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="rounded-sm border border-line p-4">
        <h3 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Add virtual funds</h3>
        <MoneyForm action={depositAction} kind="add" />
      </div>
      <div className="rounded-sm border border-line p-4">
        <h3 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">Withdraw</h3>
        <MoneyForm action={withdrawAction} kind="withdraw" />
      </div>
    </div>
  );
}
