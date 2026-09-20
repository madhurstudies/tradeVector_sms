'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { Button, Field, Input } from '@/components/ui/primitives';
import { EMPTY_FORM_STATE, type FormState } from '@/lib/auth/form-state';

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export interface ScripOption {
  id: number;
  symbol: string;
  exchange: string;
  companyName: string;
  held: boolean;
}

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? '…' : 'Record'}
    </Button>
  );
}

/**
 * Enter a split, bonus or dividend by hand (Charter §6). The fields follow
 * the exchange's wording — split 1:5, bonus 1:2, dividend ₹ per share — and
 * the page explains what each does to a position.
 */
export function CorporateActionForm({ action, scrips, today }: { action: Action; scrips: ScripOption[]; today: string }) {
  const [state, formAction] = useActionState(action, EMPTY_FORM_STATE);
  const values = state.values ?? {};
  const [type, setType] = useState<string>(values.actionType || 'SPLIT');
  const select = 'h-10 w-full rounded-sm border border-line bg-bg px-3 text-sm text-fg focus:border-buy focus:outline-none';

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Scrip" htmlFor="ca-scrip" error={state.errors?.instrumentId}>
          {/* Keyed on the returned value: React resets the form AFTER the action commits, and a <select> resets to the option that was selected at mount — remounting on a refused submit keeps the scrip. */}
          <select key={values.instrumentId ?? ''} id="ca-scrip" name="instrumentId" defaultValue={values.instrumentId ?? ''} className={select} required>
            <option value="" disabled>
              Pick a scrip you hold or watch
            </option>
            {scrips.map((s) => (
              <option key={s.id} value={s.id}>
                {s.symbol} · {s.exchange}
                {s.held ? ' · held' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Action" htmlFor="ca-type" error={state.errors?.actionType}>
          <select id="ca-type" name="actionType" value={type} onChange={(e) => setType(e.target.value)} className={select}>
            <option value="SPLIT">Split (face value cut — 1:5 means one share becomes five)</option>
            <option value="BONUS">Bonus (1:2 means one extra share for every two held)</option>
            <option value="DIVIDEND">Dividend (₹ per share, credited to cash)</option>
          </select>
        </Field>
        <Field label="Ex-date (IST)" htmlFor="ca-exdate" error={state.errors?.exDate} hint="The day the price opens adjusted. Applied on or after it, to every open position in the scrip.">
          <Input id="ca-exdate" type="date" name="exDate" defaultValue={values.exDate ?? today} required />
        </Field>
        {type === 'DIVIDEND' ? (
          <Field label="Dividend per share (₹)" htmlFor="ca-amount" error={state.errors?.amount}>
            <Input id="ca-amount" name="amount" inputMode="decimal" defaultValue={values.amount ?? ''} placeholder="5.50" />
          </Field>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Field label={type === 'SPLIT' ? 'From (old shares)' : 'Bonus shares'} htmlFor="ca-from" error={state.errors?.ratioFrom}>
              <Input id="ca-from" name="ratioFrom" inputMode="numeric" defaultValue={values.ratioFrom ?? '1'} />
            </Field>
            <Field label={type === 'SPLIT' ? 'To (new shares)' : 'For every … held'} htmlFor="ca-to" error={state.errors?.ratioTo}>
              <Input id="ca-to" name="ratioTo" inputMode="numeric" defaultValue={values.ratioTo ?? (type === 'SPLIT' ? '5' : '1')} />
            </Field>
          </div>
        )}
      </div>
      {state.message ? <p role={state.ok ? 'status' : 'alert'} className={state.ok ? 'text-sm text-profit' : 'text-sm text-loss'}>{state.message}</p> : null}
      <div>
        <Submit />
      </div>
    </form>
  );
}
