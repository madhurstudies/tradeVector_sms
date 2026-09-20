'use server';

/**
 * The trade window's submit. Validation is the shared schema; the numbers are
 * `placeMarketOrder`'s — the same preview function the window showed, run on
 * the server against the quote the server fetched. Outside market hours the
 * same submit queues the order for the next open (`queueOrder`); the window
 * has already told the trader which of the two it will be.
 */

import { revalidatePath } from 'next/cache';

import type { FormState } from '@/lib/auth/form-state';
import { requireUser } from '@/lib/auth/session';
import type { Exchange } from '@/lib/charges/types';
import { getActiveRates } from '@/lib/charges/profile';
import { getInstrumentById } from '@/lib/db/queries/instruments';
import { getMarketClock } from '@/lib/market';
import { getQuotesFor } from '@/lib/market/quotes';
import { SERVER_CHECK_EVERY_MS } from '@/lib/market/refresh';
import { formatPaise, formatSignedPaise, parseRupees } from '@/lib/money';
import { formatIST } from '@/lib/time/ist';
import { parseOrderInput } from '@/lib/trading/order-input';
import { placeMarketOrder, type PlaceOrderResult } from '@/lib/trading/place-order';
import { refreshAnalytics } from '@/lib/analytics/cache';
import { appGetEvents, runAppAutomation } from '@/lib/trading/automation-deps';
import { updatePlan } from '@/lib/trading/plan';
import { cancelQueuedOrder, fillQueuedOrders, queueOrder } from '@/lib/trading/queue-order';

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

  const rejected = (r: { orderId: number | null; reason: string; field?: string }): FormState => {
    if (r.orderId !== null) revalidatePath('/orders');
    return { ok: false, message: r.field ? undefined : r.reason, errors: r.field ? { [r.field]: r.reason } : undefined, values: parsed.values };
  };
  const filled = async (r: Extract<PlaceOrderResult, { status: 'FILLED' }>): Promise<FormState> => {
    if (r.positionStatus === 'CLOSED') await refreshAnalytics(user.id, marketClock.now());
    revalidatePath('/', 'layout');
    const verb = input.side === 'BUY' ? 'Bought' : 'Sold';
    const fill = formatPaise(r.preview.fill.fillPaise);
    const closed =
      r.positionStatus === 'CLOSED' && r.realisedNetPnlPaise !== null ? ` Position closed — net P&L ${formatSignedPaise(r.realisedNetPnlPaise)} after all charges.` : '';
    return {
      ok: true,
      message: `${verb} ${input.quantity} ${instrument.symbol} @ ${fill} (${input.product}${input.orderType === 'LIMIT' ? ', limit' : ''}). Charges ${formatPaise(r.chargesPaise)}. Cash ${formatPaise(r.balanceAfterPaise)}.${closed}`,
    };
  };

  // A limit order rests (or fills at once if marketable); a market order after hours waits for the open.
  if (input.orderType === 'LIMIT' || !marketClock.acceptsOrders()) {
    const queued = await queueOrder({ userId: user.id, instrument, input, quote, rates, marketClock });
    if (queued.status === 'REJECTED') return rejected(queued);
    if (queued.status === 'FILLED') return filled(queued.result);
    revalidatePath('/', 'layout');
    const est = queued.estimate;
    const when = formatIST(queued.executeAt, { seconds: false });
    const message =
      input.orderType === 'LIMIT'
        ? `Limit order resting: ${input.side} ${input.quantity} ${instrument.symbol} (${input.product}) at ${formatPaise(input.limitPrice!)}, good for the session ${marketClock.acceptsOrders() ? 'until 15:30 today' : `starting ${when}`}. It fills when the price reaches your limit. Estimated ${input.side === 'BUY' ? 'debit' : 'credit'} ${formatPaise(est.netPaise)}. Cancel it from Orders until then.`
        : `Queued: ${input.side} ${input.quantity} ${instrument.symbol} (${input.product}) will fill at the opening price on ${when}. Estimated ${input.side === 'BUY' ? 'debit' : 'credit'} ${formatPaise(est.netPaise)} at the last price ${formatPaise(quote.ltpPaise)}. Cancel it from Orders until then.`;
    return { ok: true, message };
  }

  const result = await placeMarketOrder({ userId: user.id, instrument, input, quote, rates, marketClock });
  if (result.status === 'REJECTED') return rejected(result);
  return filled(result);
}

/** The Cancel button on a queued order. Silently a no-op if it already resolved — the page shows what happened. */
export async function cancelQueuedOrderAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = Number(formData.get('id'));
  if (!Number.isInteger(id) || id <= 0) return;
  const marketClock = await getMarketClock();
  await cancelQueuedOrder(user.id, id, marketClock.now());
  revalidatePath('/', 'layout');
}

/**
 * "Check now" on the Orders page, and the silent check the pages run on
 * load during the session: the same routines the jobs run, for this trader
 * only — queued market orders at the open, then stops / targets / resting
 * limits / overdue square-offs on the bars so far. Throttled per user so a
 * page refresh every few seconds does not re-fetch bars every time.
 */
export async function fillQueuedNowAction(): Promise<void> {
  const user = await requireUser();
  await checkNow(user.id, true);
  revalidatePath('/', 'layout');
}

const lastCheck = new Map<string, number>();

async function checkNow(userId: string, force: boolean): Promise<boolean> {
  const marketClock = await getMarketClock();
  const now = marketClock.now().getTime();
  const since = now - (lastCheck.get(userId) ?? 0);
  if (!force && since >= 0 && since < SERVER_CHECK_EVERY_MS) return false; // a clock moved back (a pinned dev clock) is never "too soon"
  lastCheck.set(userId, now);
  const filled = await fillQueuedOrders({ marketClock, userId, getQuotes: (targets) => getQuotesFor(targets, { marketOpen: true }), getRates: getActiveRates, getEvents: appGetEvents });
  const auto = await runAppAutomation({ userId });
  return filled.filled + filled.rejected + filled.expired + auto.limitsFilled + auto.limitsRejected + auto.stopsHit + auto.targetsHit + auto.squaredOff + auto.corporateApplied > 0;
}

/** Called by `<CheckOnLoad>` when a page opens during the session. Returns true when something changed and the page should refresh. */
export async function checkOnLoadAction(): Promise<boolean> {
  const user = await requireUser();
  const marketClock = await getMarketClock();
  if (!marketClock.isLive()) return false;
  return checkNow(user.id, false);
}

/** Edit a position's stop / target from its row. Every change is recorded in `order_modifications`. */
export async function updatePlanAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const positionId = Number(formData.get('positionId'));
  const slText = String(formData.get('plannedSl') ?? '').trim();
  const targetText = String(formData.get('plannedTarget') ?? '').trim();
  const reason = String(formData.get('reason') ?? '').slice(0, 200);
  const values = { plannedSl: slText, plannedTarget: targetText, reason };
  const plannedSl = slText === '' ? null : parseRupees(slText);
  const plannedTarget = targetText === '' ? null : parseRupees(targetText);
  if (slText !== '' && plannedSl === null) return { ok: false, errors: { plannedSl: 'Enter a rupee amount' }, values };
  if (targetText !== '' && plannedTarget === null) return { ok: false, errors: { plannedTarget: 'Enter a rupee amount' }, values };
  if (!Number.isInteger(positionId) || positionId <= 0) return { ok: false, message: 'Unknown position', values };

  // The plan in force is judged on every bar so far before it can be changed: a stop already touched is executed, not edited away.
  await checkNow(user.id, true);
  const marketClock = await getMarketClock();
  const instrumentId = Number(formData.get('instrumentId'));
  const instrument = Number.isInteger(instrumentId) ? await getInstrumentById(instrumentId) : null;
  const quote = instrument ? (await getQuotesFor([{ id: instrument.id, symbol: instrument.symbol, exchange: instrument.exchange as Exchange }])).get(instrument.id) : undefined;
  const r = await updatePlan({ userId: user.id, positionId, plannedSl, plannedTarget, reason, now: marketClock.now(), ltpPaise: quote?.ltpPaise });
  if (!r.ok) return { ok: false, message: r.field ? undefined : r.error, errors: r.field ? { [r.field]: r.error } : undefined, values };
  revalidatePath('/', 'layout');
  return { ok: true, message: r.changed.length === 0 ? 'No change' : `Plan updated (${r.changed.join(', ')}) — recorded.` };
}
