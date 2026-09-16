'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { Button, Field, Input } from '@/components/ui/primitives';
import { EMPTY_FORM_STATE, type FormState } from '@/lib/auth/form-state';

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? '…' : 'Save as new version'}
    </Button>
  );
}

const GROUPS: { title: string; note: string; fields: { name: string; label: string; unit: '%' | '₹' }[] }[] = [
  {
    title: 'Brokerage',
    note: 'Zerodha: ₹0 delivery; intraday 0.03% or ₹20 per order, whichever is lower.',
    fields: [
      { name: 'brokerageDelPct', label: 'Delivery (both sides)', unit: '%' },
      { name: 'brokerageIntraPct', label: 'Intraday (both sides)', unit: '%' },
      { name: 'brokerageIntraCap', label: 'Intraday cap per order', unit: '₹' },
    ],
  },
  {
    title: 'Statutory',
    note: 'STT and stamp duty round to the rupee on the contract note. Stamp is buy side only; intraday STT is sell side only.',
    fields: [
      { name: 'sttDeliveryPct', label: 'STT delivery (both sides)', unit: '%' },
      { name: 'sttIntradaySellPct', label: 'STT intraday (sell)', unit: '%' },
      { name: 'stampDelBuyPct', label: 'Stamp duty delivery (buy)', unit: '%' },
      { name: 'stampIntraBuyPct', label: 'Stamp duty intraday (buy)', unit: '%' },
      { name: 'sebiFeePct', label: 'SEBI turnover fee', unit: '%' },
      { name: 'gstPct', label: 'GST on brokerage + exchange + SEBI', unit: '%' },
    ],
  },
  {
    title: 'Exchange',
    note: 'NSE adds IPFT (₹10/crore) to its transaction charge; BSE has none. BSE rate applies to the A/B/E/F/G/W groups only.',
    fields: [
      { name: 'exchTxnNsePct', label: 'NSE transaction charge', unit: '%' },
      { name: 'ipftNsePct', label: 'NSE IPFT', unit: '%' },
      { name: 'exchTxnBsePct', label: 'BSE transaction charge', unit: '%' },
    ],
  },
  {
    title: 'Fills',
    note: 'Slippage moves every market fill against you before tick rounding (Charter §5.3).',
    fields: [{ name: 'slippagePct', label: 'Slippage per fill', unit: '%' }],
  },
];

export function ChargeProfileForm({ action, initial, version }: { action: Action; initial: Record<string, string>; version: number }) {
  const [state, formAction] = useActionState(action, EMPTY_FORM_STATE);
  const values = state.values ?? initial;
  const v = (name: string) => values[name] ?? '';

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      {state.message ? (
        <p role="status" className={`rounded-sm border px-3 py-2 text-xs ${state.ok ? 'border-profit/40 text-profit' : 'border-loss/40 text-loss'}`}>
          {state.message}
        </p>
      ) : null}

      <Field label="Profile name" htmlFor="cp-name" error={state.errors?.name} hint={`Currently version ${version}. Saving creates version ${version + 1}.`}>
        <Input id="cp-name" name="name" defaultValue={v('name')} maxLength={60} className="max-w-md" aria-invalid={Boolean(state.errors?.name)} />
      </Field>

      {GROUPS.map((g) => (
        <fieldset key={g.title} className="rounded-sm border border-line p-4">
          <legend className="px-1 text-xs font-semibold tracking-wide text-muted uppercase">{g.title}</legend>
          <p className="mb-3 text-[11px] text-muted">{g.note}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.fields.map((f) => (
              <Field key={f.name} label={f.label} htmlFor={`cp-${f.name}`} error={state.errors?.[f.name]}>
                <div className="relative">
                  <Input id={`cp-${f.name}`} name={f.name} inputMode="decimal" defaultValue={v(f.name)} className="tnum h-9 pr-8 text-right" aria-invalid={Boolean(state.errors?.[f.name])} />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted">{f.unit}</span>
                </div>
              </Field>
            ))}
          </div>
        </fieldset>
      ))}

      <fieldset className="rounded-sm border border-line p-4">
        <legend className="px-1 text-xs font-semibold tracking-wide text-muted uppercase">DP charge</legend>
        <p className="mb-3 text-[11px] text-muted">Charged once per scrip per day on delivery sells — a debit from the demat account, so it is what makes small CNC trades expensive.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="DP charge per scrip per day" htmlFor="cp-dpCharge" error={state.errors?.dpCharge}>
            <div className="relative">
              <Input id="cp-dpCharge" name="dpCharge" inputMode="decimal" defaultValue={v('dpCharge')} className="tnum h-9 pr-8 text-right" />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted">₹</span>
            </div>
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="dpGstApplies" defaultChecked={v('dpGstApplies') === 'on'} className="h-4 w-4 accent-fg" />
            GST applies to DP
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="dpEnabled" defaultChecked={v('dpEnabled') === 'on'} className="h-4 w-4 accent-fg" />
            Charge DP at all
          </label>
        </div>
      </fieldset>

      <div className="flex items-center gap-3">
        <Submit />
        <span className="text-[11px] text-muted">Every fill snapshots the version it used; changing rates never rewrites old P&L.</span>
      </div>
    </form>
  );
}
