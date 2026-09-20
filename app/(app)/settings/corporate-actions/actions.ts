'use server';

import { revalidatePath } from 'next/cache';

import type { FormState } from '@/lib/auth/form-state';
import { requireUser } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { getInstrumentById } from '@/lib/db/queries/instruments';
import { getMarketClock } from '@/lib/market';
import { parseCorporateActionInput } from '@/lib/trading/corporate-action-input';
import { applyDueActions, recordActions } from '@/lib/trading/corporate-actions';

/**
 * Record a split, bonus or dividend by hand (Charter §6, decision 25). The
 * row is global — an action belongs to the scrip, not the trader — and is
 * applied at once if its ex-date has arrived, to every open position in
 * that scrip, exactly as the job would apply one Yahoo reported.
 */
export async function addCorporateActionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = parseCorporateActionInput(formData);
  if (!parsed.event || !parsed.data) return { ok: false, errors: parsed.errors, values: parsed.values, message: 'Fix the highlighted fields' };
  const instrument = await getInstrumentById(parsed.data.instrumentId);
  if (!instrument) return { ok: false, errors: { instrumentId: 'Unknown scrip' }, values: parsed.values };

  const added = await recordActions(instrument.id, [parsed.event], 'manual', db);
  if (added === 0) return { ok: false, message: `${instrument.symbol} already has a ${parsed.event.actionType.toLowerCase()} on ${parsed.event.exDate} on file`, values: parsed.values };
  const marketClock = await getMarketClock();
  const applied = await applyDueActions(db, marketClock.now());
  revalidatePath('/', 'layout');
  const touched = applied.positionsTouched;
  return {
    ok: true,
    message:
      parsed.event.exDate <= marketClock.tradingDayIST()
        ? `Recorded and applied: ${touched} open position${touched === 1 ? '' : 's'} ${parsed.event.actionType === 'DIVIDEND' ? 'credited' : 'rescaled'}.`
        : `Recorded. It applies on ${parsed.event.exDate}, to whatever is open in ${instrument.symbol} that day.`,
  };
}
