'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { Button, Input, cx } from '@/components/ui/primitives';
import { EMPTY_FORM_STATE, type FormState } from '@/lib/auth/form-state';
import { formatPaiseBare, type Paise } from '@/lib/money';

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

function Save() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="ghost" className="h-7 px-2.5 text-xs" disabled={pending}>
      {pending ? '…' : 'Save'}
    </Button>
  );
}

/**
 * "Edit plan" on a position row: the stop and target the automation enforces
 * (`lib/trading/automation.ts`), edited after entry through `updatePlan`.
 * Every change is recorded against the entry order in `order_modifications`
 * with the reason; lowering or removing the stop marks the position as
 * widened for the adherence metric (Charter §15.3). The form says so.
 */
export function PlanEditor({ positionId, instrumentId, plannedSl, plannedTarget, action }: { positionId: number; instrumentId: number; plannedSl: Paise | null; plannedTarget: Paise | null; action: Action }) {
  const [state, formAction] = useActionState(action, EMPTY_FORM_STATE);
  // Open until a NEW state arrives that is a success: the form remembers the
  // state it was opened under, and a save that went through closes it.
  const [openedUnder, setOpenedUnder] = useState<FormState | null>(null);
  const open = openedUnder !== null && (openedUnder === state || !state.ok);
  const setOpen = (next: boolean) => setOpenedUnder(next ? state : null);

  const values = state.values ?? { plannedSl: plannedSl === null ? '' : formatPaiseBare(plannedSl), plannedTarget: plannedTarget === null ? '' : formatPaiseBare(plannedTarget), reason: '' };

  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="cursor-pointer text-[11px] text-muted underline decoration-dotted underline-offset-2 hover:text-fg"
        aria-expanded={open}
        aria-controls={`plan-editor-${positionId}`}
      >
        {plannedSl === null && plannedTarget === null ? 'set a stop / target' : 'edit plan'}
      </button>
      {state.ok && state.message ? <span className="text-[11px] text-profit">{state.message}</span> : null}
      {open ? (
        <form id={`plan-editor-${positionId}`} action={formAction} className="mt-1.5 flex w-72 max-w-full flex-col gap-1.5 rounded-sm border border-line bg-bg p-2 text-xs">
          <input type="hidden" name="positionId" value={positionId} />
          <input type="hidden" name="instrumentId" value={instrumentId} />
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-muted">Stop loss ₹</span>
              <Input name="plannedSl" inputMode="decimal" defaultValue={values.plannedSl} placeholder="none" className={cx('h-7 text-right text-xs', state.errors?.plannedSl && 'border-sell')} aria-invalid={Boolean(state.errors?.plannedSl)} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] text-muted">Target ₹</span>
              <Input name="plannedTarget" inputMode="decimal" defaultValue={values.plannedTarget} placeholder="none" className={cx('h-7 text-right text-xs', state.errors?.plannedTarget && 'border-sell')} aria-invalid={Boolean(state.errors?.plannedTarget)} />
            </label>
          </div>
          <Input name="reason" defaultValue={values.reason} placeholder="Why? (recorded with the change)" maxLength={200} className="h-7 text-xs" />
          {state.errors?.plannedSl || state.errors?.plannedTarget || (!state.ok && state.message) ? (
            <p className="text-loss">{state.errors?.plannedSl ?? state.errors?.plannedTarget ?? state.message}</p>
          ) : null}
          <p className="text-[10px] text-muted">Lowering or removing the stop counts as widening it.</p>
          <div className="flex justify-end gap-1">
            <Button type="button" variant="ghost" className="h-7 px-2.5 text-xs" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Save />
          </div>
        </form>
      ) : null}
    </span>
  );
}
