import { beforeAll, describe, expect, it, vi } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * `placeOrderAction` end to end: the form's FormData in, the FormState the
 * window renders out, with the real database, the dev fixture quote and the
 * dev clock pinned mid-session. Only the session and Next's cache
 * revalidation are stubbed — neither exists outside a request.
 */
const session = vi.hoisted(() => ({ userId: '' }));
vi.mock('@/lib/auth/session', () => ({
  requireUser: async () => ({ id: session.userId, email: 'funded@local', displayName: 'Funded Account' }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

describe.skipIf(!HAS_TEST_DB)('placeOrderAction', () => {
  let reliance: number;

  beforeAll(async () => {
    await resetTestDb();
    const { seedDatabase } = await import('@/lib/db/seed');
    await seedDatabase();
    const { db } = await import('@/lib/db');
    const { instruments, users } = await import('@/lib/db/schema');
    const { and, eq } = await import('drizzle-orm');
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'funded@local'));
    session.userId = u!.id;
    const [r] = await db.select({ id: instruments.id }).from(instruments).where(and(eq(instruments.symbol, 'RELIANCE'), eq(instruments.exchange, 'NSE')));
    reliance = r!.id;

    const { setClock } = await import('@/lib/dev/commands');
    setClock('2026-09-16T12:30:00+05:30'); // a Wednesday, mid-session; fixture RELIANCE = ₹1,257.50
    const { invalidateMarketClock } = await import('@/lib/market');
    invalidateMarketClock();
  }, 90_000);

  function form(over: Record<string, string> = {}): FormData {
    const fd = new FormData();
    const fields: Record<string, string> = {
      instrumentId: String(reliance),
      side: 'BUY',
      product: 'CNC',
      quantity: '50',
      thesis: 'Breakout above 1250 resistance on volume',
      setupTag: 'breakout',
      conviction: '4',
      emotionPre: 'calm',
      plannedSl: '1230',
      plannedTarget: '1310',
      ...over,
    };
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    return fd;
  }

  it('returns field errors from the shared schema without touching the database', async () => {
    const { placeOrderAction } = await import('@/app/(app)/trade/actions');
    const { EMPTY_FORM_STATE } = await import('@/lib/auth/form-state');
    const r = await placeOrderAction(EMPTY_FORM_STATE, form({ quantity: '0', thesis: 'meh' }));
    expect(r.ok).toBe(false);
    expect(r.errors?.quantity).toMatch(/at least 1/);
    expect(r.errors?.thesis).toMatch(/at least 10/);
    expect(r.values?.thesis).toBe('meh');
  });

  it('places the §13 mockup buy and reports the fill, the charges and the cash left', async () => {
    const { placeOrderAction } = await import('@/app/(app)/trade/actions');
    const { EMPTY_FORM_STATE } = await import('@/lib/auth/form-state');
    const { listOrders } = await import('@/lib/db/queries/orders');
    const { revalidatePath } = await import('next/cache');

    const r = await placeOrderAction(EMPTY_FORM_STATE, form());
    expect(r).toEqual({ ok: true, message: 'Bought 50 RELIANCE @ ₹1,258.15 (CNC). Charges ₹74.35. Cash ₹4,37,018.15.' });
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');

    const [row] = await listOrders(session.userId);
    expect(row?.order).toMatchObject({ status: 'FILLED', quantity: 50, stoplossPaise: 123_000, targetPaise: 131_000 });
    expect(row?.trade?.fillPricePaise).toBe(125_815);
    expect(row?.charges?.totalPaise).toBe(7435);
  });

  it('attaches a rejection to the field the window shows it under', async () => {
    const { placeOrderAction } = await import('@/app/(app)/trade/actions');
    const { EMPTY_FORM_STATE } = await import('@/lib/auth/form-state');
    // A long's plan on a sell is the wrong way round — that is caught first, on its own field…
    const plan = await placeOrderAction(EMPTY_FORM_STATE, form({ side: 'SELL', quantity: '60' }));
    expect(plan.ok).toBe(false);
    expect(plan.errors?.plannedSl).toBe('Stop loss must be above the current price');
    // …and with the plan cleared, the quantity is what the account cannot do.
    const r = await placeOrderAction(EMPTY_FORM_STATE, form({ side: 'SELL', quantity: '60', plannedSl: '', plannedTarget: '' }));
    expect(r.ok).toBe(false);
    expect(r.errors?.quantity).toBe('You hold 50 RELIANCE (CNC); cannot sell 60');
  });

  it('saveChargeProfileAction validates the form and saves a new version the next fill uses', async () => {
    const { saveChargeProfileAction } = await import('@/app/(app)/settings/charges/actions');
    const { inputValuesFromRates } = await import('@/lib/charges/profile-input');
    const { ZERODHA_DEFAULTS } = await import('@/lib/charges/defaults');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { EMPTY_FORM_STATE } = await import('@/lib/auth/form-state');

    const fd = new FormData();
    for (const [k, v] of Object.entries(inputValuesFromRates(ZERODHA_DEFAULTS, 'Edited'))) if (v !== '') fd.set(k, v);
    fd.set('slippagePct', '0.1'); // 10 bps
    fd.set('sttDeliveryPct', 'lots');
    const bad = await saveChargeProfileAction(EMPTY_FORM_STATE, fd);
    expect(bad.ok).toBe(false);
    expect(bad.errors?.sttDeliveryPct).toMatch(/percentage/);
    expect((await getActiveRates(session.userId)).profileVersion).toBe(1);

    fd.set('sttDeliveryPct', '0.1');
    const good = await saveChargeProfileAction(EMPTY_FORM_STATE, fd);
    expect(good).toMatchObject({ ok: true, message: expect.stringMatching(/version 2/) });
    expect(await getActiveRates(session.userId)).toMatchObject({ profileVersion: 2, slippageBps: 10 });
  });

  it('sells the position and reports the net P&L after every charge', async () => {
    const { placeOrderAction } = await import('@/app/(app)/trade/actions');
    const { EMPTY_FORM_STATE } = await import('@/lib/auth/form-state');
    const { getCashBalance } = await import('@/lib/db/queries/account');

    const r = await placeOrderAction(EMPTY_FORM_STATE, form({ side: 'SELL', quantity: '50', plannedSl: '', plannedTarget: '', thesis: 'Thesis invalidated, closing flat' }));
    expect(r.ok).toBe(true);
    // Gross (1,256.85 − 1,258.15) × 50 = −₹65.00; entry charges ₹74.35; exit charges on ₹62,842.50 incl. DP ₹15.34
    // Profile v2 (10 bps slippage) from the previous test: ₹1,257.50 − 125.75 → 1,256.24 → down to the tick → ₹1,256.20
    expect(r.message).toMatch(/^Sold 50 RELIANCE @ ₹1,256.20 \(CNC\)\. Charges ₹[\d,.]+\. Cash ₹[\d,.]+\. Position closed — net P&L -₹[\d,.]+ after all charges\.$/);
    const net = Number(/net P&L -₹([\d,.]+)/.exec(r.message!)![1]!.replace(/,/g, '')) * 100;
    expect(Math.round(net)).toBe(50_000_000 - (await getCashBalance(session.userId)));
  });

  it('editing a plan first judges the old plan on the bars so far: a stop already touched is executed, not edited away', async () => {
    const { placeOrderAction, updatePlanAction } = await import('@/app/(app)/trade/actions');
    const { EMPTY_FORM_STATE } = await import('@/lib/auth/form-state');
    const { setClock, setPrice } = await import('@/lib/dev/commands');
    const { invalidateMarketClock } = await import('@/lib/market');
    const { getOpenPosition } = await import('@/lib/db/queries/positions');
    const { db } = await import('@/lib/db');
    const { positions } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');

    const bought = await placeOrderAction(EMPTY_FORM_STATE, form({ quantity: '10', plannedSl: '1230', plannedTarget: '' }));
    expect(bought.ok).toBe(true);
    const open = (await getOpenPosition(session.userId, reliance, 'CNC'))!;
    // Half an hour on, the price has fallen through the stop; nobody has looked yet.
    setClock('2026-09-16T13:00:00+05:30');
    invalidateMarketClock();
    setPrice('RELIANCE', 122_500);
    const fd = new FormData();
    fd.set('positionId', String(open.id));
    fd.set('instrumentId', String(reliance));
    fd.set('plannedSl', '1200');
    fd.set('reason', 'giving it room');
    const edit = await updatePlanAction(EMPTY_FORM_STATE, fd);
    expect(edit.ok).toBe(false);
    expect(edit.message).toMatch(/not open/);
    const [pos] = await db.select().from(positions).where(eq(positions.id, open.id));
    expect(pos).toMatchObject({ status: 'CLOSED', exitReason: 'SL_HIT', plannedSlPaise: 123_000 });
  });
});
