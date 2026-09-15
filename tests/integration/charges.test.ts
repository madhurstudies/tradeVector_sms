import { beforeEach, describe, expect, it } from 'vitest';

import { HAS_TEST_DB, resetTestDb } from './helpers';

/**
 * The two parts of lib/charges/ that touch the database:
 *  - resolving a user's active profile into engine rates
 *  - the per-scrip-per-day DP lookup (Appendix A #6 and #7 against real rows)
 *
 * Trades are inserted directly here because the order path does not exist
 * until week 3; these rows have the shape that path will produce.
 */
describe.skipIf(!HAS_TEST_DB)('charge profile resolution', () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  it('a new user gets Zerodha defaults, version 1', async () => {
    const { createUser } = await import('@/lib/db/queries/users');
    const { hashPassword } = await import('@/lib/auth/password');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { ZERODHA_DEFAULTS } = await import('@/lib/charges/defaults');

    const user = await createUser({ email: 'rates@example.com', displayName: 'R', passwordHash: await hashPassword('correct-horse-battery') });
    const rates = await getActiveRates(user.id);

    expect(rates).toEqual(ZERODHA_DEFAULTS);
  });

  it('a modified profile flows through to the engine', async () => {
    const { createUser } = await import('@/lib/db/queries/users');
    const { hashPassword } = await import('@/lib/auth/password');
    const { getActiveRates } = await import('@/lib/charges/profile');
    const { calculateCharges } = await import('@/lib/charges/engine');
    const { db } = await import('@/lib/db');
    const { chargeProfiles } = await import('@/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    const { paise } = await import('@/lib/money');

    const user = await createUser({ email: 'dpoff@example.com', displayName: 'D', passwordHash: await hashPassword('correct-horse-battery') });
    await db.update(chargeProfiles).set({ dpEnabled: false }).where(eq(chargeProfiles.userId, user.id));

    const rates = await getActiveRates(user.id);
    const sell = calculateCharges({ side: 'SELL', product: 'CNC', exchange: 'NSE', quantity: 100, pricePaise: paise(100_000) }, rates);
    expect(sell.dpChargePaise).toBe(0);
    expect(sell.totalPaise).toBe(10_374); // Appendix A #5
  });
});

describe.skipIf(!HAS_TEST_DB)('DP once per scrip per day', () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  /** Insert a delivery sell with its breakdown, the shape the order path will write. */
  async function recordSell(userId: string, instrumentId: number, executedAt: Date, dpPaise: number) {
    const { db } = await import('@/lib/db');
    const { orders, trades, chargeBreakdowns } = await import('@/lib/db/schema');
    const [order] = await db.insert(orders).values({
      userId, instrumentId, side: 'SELL', product: 'CNC', orderType: 'MARKET', quantity: 10,
      status: 'FILLED', placedAt: executedAt, resolvedAt: executedAt,
    }).returning({ id: orders.id });
    const [trade] = await db.insert(trades).values({
      orderId: order!.id, userId, instrumentId, side: 'SELL', product: 'CNC', quantity: 10,
      fillPricePaise: 100_000, turnoverPaise: 1_000_000, executedAt,
    }).returning({ id: trades.id });
    await db.insert(chargeBreakdowns).values({
      tradeId: trade!.id, dpChargePaise: dpPaise, totalPaise: 1000 + dpPaise, profileVersion: 1,
    });
  }

  async function setup() {
    const { createUser } = await import('@/lib/db/queries/users');
    const { hashPassword } = await import('@/lib/auth/password');
    const { db } = await import('@/lib/db');
    const { instruments } = await import('@/lib/db/schema');
    const user = await createUser({ email: 'dp@example.com', displayName: 'DP', passwordHash: await hashPassword('correct-horse-battery') });
    const [rel] = await db.insert(instruments).values({ symbol: 'RELIANCE', exchange: 'NSE', yahooSymbol: 'RELIANCE.NS', isin: 'INE002A01018', companyName: 'Reliance' }).returning({ id: instruments.id });
    const [relBse] = await db.insert(instruments).values({ symbol: 'RELIANCE', exchange: 'BSE', yahooSymbol: 'RELIANCE.BO', isin: 'INE002A01018', companyName: 'Reliance' }).returning({ id: instruments.id });
    const [tcs] = await db.insert(instruments).values({ symbol: 'TCS', exchange: 'NSE', yahooSymbol: 'TCS.NS', isin: 'INE467B01029', companyName: 'TCS' }).returning({ id: instruments.id });
    return { user, rel: rel!.id, relBse: relBse!.id, tcs: tcs!.id };
  }

  const ist = (s: string) => new Date(s); // helper for readable IST instants

  it('#6 second sell of the same scrip on the same IST day: already charged', async () => {
    const { hasDpBeenChargedToday } = await import('@/lib/charges/dp');
    const { user, rel } = await setup();

    expect(await hasDpBeenChargedToday({ userId: user.id, instrumentId: rel, tradingDayIST: '2026-09-15' })).toBe(false);
    await recordSell(user.id, rel, ist('2026-09-15T09:30:00+05:30'), 1534);
    expect(await hasDpBeenChargedToday({ userId: user.id, instrumentId: rel, tradingDayIST: '2026-09-15' })).toBe(true);
  });

  it('#7 a different scrip on the same day: not charged yet', async () => {
    const { hasDpBeenChargedToday } = await import('@/lib/charges/dp');
    const { user, rel, tcs } = await setup();
    await recordSell(user.id, rel, ist('2026-09-15T09:30:00+05:30'), 1534);
    expect(await hasDpBeenChargedToday({ userId: user.id, instrumentId: tcs, tradingDayIST: '2026-09-15' })).toBe(false);
  });

  it('is keyed on ISIN: RELIANCE on BSE after RELIANCE on NSE is the same scrip', async () => {
    const { hasDpBeenChargedToday } = await import('@/lib/charges/dp');
    const { user, rel, relBse } = await setup();
    await recordSell(user.id, rel, ist('2026-09-15T09:30:00+05:30'), 1534);
    expect(await hasDpBeenChargedToday({ userId: user.id, instrumentId: relBse, tradingDayIST: '2026-09-15' })).toBe(true);
  });

  it('uses the IST calendar day, not UTC', async () => {
    const { hasDpBeenChargedToday } = await import('@/lib/charges/dp');
    const { user, rel } = await setup();
    // 23:30 IST on the 15th is 18:00 UTC on the 15th — same IST day as a 09:30 sell.
    await recordSell(user.id, rel, ist('2026-09-15T23:30:00+05:30'), 1534);
    expect(await hasDpBeenChargedToday({ userId: user.id, instrumentId: rel, tradingDayIST: '2026-09-15' })).toBe(true);
    // And a sell at 00:30 IST on the 16th (19:00 UTC on the 15th) belongs to the 16th.
    expect(await hasDpBeenChargedToday({ userId: user.id, instrumentId: rel, tradingDayIST: '2026-09-16' })).toBe(false);
  });

  it('yesterday does not count', async () => {
    const { hasDpBeenChargedToday } = await import('@/lib/charges/dp');
    const { user, rel } = await setup();
    await recordSell(user.id, rel, ist('2026-09-14T14:00:00+05:30'), 1534);
    expect(await hasDpBeenChargedToday({ userId: user.id, instrumentId: rel, tradingDayIST: '2026-09-15' })).toBe(false);
  });

  it('a trade that recorded zero DP does not count as charged', async () => {
    const { hasDpBeenChargedToday } = await import('@/lib/charges/dp');
    const { user, rel } = await setup();
    await recordSell(user.id, rel, ist('2026-09-15T09:30:00+05:30'), 0); // e.g. DP toggled off
    expect(await hasDpBeenChargedToday({ userId: user.id, instrumentId: rel, tradingDayIST: '2026-09-15' })).toBe(false);
  });

  it('is scoped to the user', async () => {
    const { hasDpBeenChargedToday } = await import('@/lib/charges/dp');
    const { createUser } = await import('@/lib/db/queries/users');
    const { hashPassword } = await import('@/lib/auth/password');
    const { user, rel } = await setup();
    const other = await createUser({ email: 'other@example.com', displayName: 'O', passwordHash: await hashPassword('correct-horse-battery') });
    await recordSell(user.id, rel, ist('2026-09-15T09:30:00+05:30'), 1534);
    expect(await hasDpBeenChargedToday({ userId: other.id, instrumentId: rel, tradingDayIST: '2026-09-15' })).toBe(false);
  });
});
