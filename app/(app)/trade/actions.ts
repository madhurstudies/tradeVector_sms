'use server';

/**
 * The trade window's submit. Validation is the shared schema; the numbers are
 * `placeMarketOrder`'s — the same preview function the window showed, run on
 * the server against the quote the server fetched.
 */

import { revalidatePath } from 'next/cache';

import type { FormState } from '@/lib/auth/form-state';
import { requireUser } from '@/lib/auth/session';
import type { Exchange } from '@/lib/charges/types';
import { getActiveRates } from '@/lib/charges/profile';
import { getInstrumentById } from '@/lib/db/queries/instruments';
import { getMarketClock } from '@/lib/market';
import { getQuotesFor } from '@/lib/market/quotes';
import { formatPaise, formatSignedPaise } from '@/lib/money';
import { parseOrderInput } from '@/lib/trading/order-input';
import { placeMarketOrder } from '@/lib/trading/place-order';

export async function placeOrderAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseOrderInput(formData);
  if (!parsed.data) return { ok: false, errors: parsed.errors, values: parsed.values };
  const input = parsed.data;

  const instrument = await getInstrumentById(input.instrumentId);
  if (!instrument) return { ok: false, message: 'That instrument does not exist', values: parsed.values };

  const [marketClock, rates, quotes] = await Promise.all([
    getMarketClock(),
    getActiveRates(user.id),
    getQuotesFor([{ id: instrument.id, symbol: instrument.symbol, exchange: instrument.exchange as Exchange }]),
  ]);
  const quote = quotes.get(instrument.id);
  if (!quote) return { ok: false, message: `No price available for ${instrument.symbol} right now; try again in a minute`, values: parsed.values };

  const result = await placeMarketOrder({ userId: user.id, instrument, input, quote, rates, marketClock });

  if (result.status === 'REJECTED') {
    if (result.orderId !== null) revalidatePath('/orders');
    return {
      ok: false,
      message: result.field ? undefined : result.reason,
      errors: result.field ? { [result.field]: result.reason } : undefined,
      values: parsed.values,
    };
  }

  revalidatePath('/', 'layout');
  const verb = input.side === 'BUY' ? 'Bought' : 'Sold';
  const fill = formatPaise(result.preview.fill.fillPaise);
  const closed =
    result.positionStatus === 'CLOSED' && result.realisedNetPnlPaise !== null
      ? ` Position closed — net P&L ${formatSignedPaise(result.realisedNetPnlPaise)} after all charges.`
      : '';
  return {
    ok: true,
    message: `${verb} ${input.quantity} ${instrument.symbol} @ ${fill} (${input.product}). Charges ${formatPaise(result.preview.charges.totalPaise)}. Cash ${formatPaise(result.balanceAfterPaise)}.${closed}`,
  };
}
