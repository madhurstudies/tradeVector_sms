'use server';

import { revalidatePath } from 'next/cache';

import type { FormState } from '@/lib/auth/form-state';
import { requireUser } from '@/lib/auth/session';
import { InsufficientFundsError, deposit, withdraw } from '@/lib/db/queries/funds';
import { formatPaise, parseRupees, rupeesToPaise, type Paise } from '@/lib/money';

/** One virtual transfer is capped at ₹1 crore — a typo guard, not a rule of the game. */
const MAX_PER_TXN: Paise = rupeesToPaise(1_00_00_000);

function parseAmount(raw: string): { amount?: Paise; error?: string } {
  const amount = parseRupees(raw);
  if (amount === null) return { error: 'Enter an amount in rupees, e.g. 5,00,000 or 2500.50' };
  if (amount <= 0) return { error: 'Amount must be more than zero' };
  if (amount > MAX_PER_TXN) return { error: `At most ${formatPaise(MAX_PER_TXN)} per transaction` };
  return { amount };
}

export async function depositAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = String(formData.get('amount') ?? '');
  const note = String(formData.get('note') ?? '').trim().slice(0, 120);
  const { amount, error } = parseAmount(raw);
  if (!amount) return { ok: false, errors: { amount: error! }, values: { amount: raw, note } };

  const r = await deposit({ userId: user.id, amountPaise: amount, note: note || 'Added funds' });
  revalidatePath('/', 'layout');
  return { ok: true, message: `Added ${formatPaise(amount)}. Balance ${formatPaise(r.balanceAfter)}.` };
}

export async function withdrawAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = String(formData.get('amount') ?? '');
  const note = String(formData.get('note') ?? '').trim().slice(0, 120);
  const { amount, error } = parseAmount(raw);
  if (!amount) return { ok: false, errors: { amount: error! }, values: { amount: raw, note } };

  try {
    const r = await withdraw({ userId: user.id, amountPaise: amount, note: note || 'Withdrew funds' });
    revalidatePath('/', 'layout');
    return { ok: true, message: `Withdrew ${formatPaise(amount)}. Balance ${formatPaise(r.balanceAfter)}.` };
  } catch (e) {
    if (e instanceof InsufficientFundsError) {
      return {
        ok: false,
        errors: { amount: `Only ${formatPaise(e.availablePaise)} available` },
        values: { amount: raw, note },
      };
    }
    throw e;
  }
}
