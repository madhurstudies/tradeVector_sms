'use server';

import { revalidatePath } from 'next/cache';

import type { FormState } from '@/lib/auth/form-state';
import { requireUser } from '@/lib/auth/session';
import { ZERODHA_DEFAULTS } from '@/lib/charges/defaults';
import { createProfileVersion } from '@/lib/charges/profile';
import { parseProfileInput, ratesFromInput } from '@/lib/charges/profile-input';

export async function saveChargeProfileAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseProfileInput(formData);
  if (!parsed.data) return { ok: false, errors: parsed.errors, values: parsed.values, message: 'Fix the highlighted fields' };

  const { profileVersion: _v, ...rates } = ratesFromInput(parsed.data, 0);
  const row = await createProfileVersion(user.id, rates, parsed.data.name);
  revalidatePath('/', 'layout');
  return { ok: true, message: `Saved as version ${row.version}. Trades from now on use it; earlier trades keep the version they were filled with.` };
}

export async function resetChargeProfileAction(): Promise<void> {
  const user = await requireUser();
  const { profileVersion: _v, ...rates } = ZERODHA_DEFAULTS;
  await createProfileVersion(user.id, rates, 'Zerodha defaults');
  revalidatePath('/', 'layout');
}
