import { describe, expect, it } from 'vitest';

import { DEMO_BOOK, DEMO_QUANTITIES, spreadOf, walkBook } from '@/lib/trading/order-book-demo';

describe('the bid/ask explainer’s order book', () => {
  it('is a sane book: bids below asks, best levels first, one-tick spread, LTP inside', () => {
    const { spreadPaise, bestBidPaise, bestAskPaise } = spreadOf(DEMO_BOOK);
    expect(spreadPaise).toBe(5);
    expect(bestBidPaise).toBeLessThan(bestAskPaise);
    expect(DEMO_BOOK.ltpPaise).toBeGreaterThanOrEqual(bestBidPaise);
    expect(DEMO_BOOK.ltpPaise).toBeLessThanOrEqual(bestAskPaise);
    for (let i = 1; i < DEMO_BOOK.asks.length; i++) expect(DEMO_BOOK.asks[i]!.pricePaise).toBeGreaterThan(DEMO_BOOK.asks[i - 1]!.pricePaise);
    for (let i = 1; i < DEMO_BOOK.bids.length; i++) expect(DEMO_BOOK.bids[i]!.pricePaise).toBeLessThan(DEMO_BOOK.bids[i - 1]!.pricePaise);
    for (const l of [...DEMO_BOOK.asks, ...DEMO_BOOK.bids]) {
      expect(l.pricePaise % 5).toBe(0); // on the ₹0.05 tick
      expect(l.quantity).toBeGreaterThan(0);
      expect(l.orders).toBeGreaterThan(0);
    }
  });

  it('a market buy of 500 lifts the first ask and part of the second, averaging ₹100.08', () => {
    const r = walkBook(DEMO_BOOK, 'BUY', 500);
    expect(r.filled).toBe(500);
    expect(r.taken.map((t) => [t.level.pricePaise, t.quantity])).toEqual([
      [10_005, 220],
      [10_010, 280],
    ]);
    expect(r.turnoverPaise).toBe(220 * 10_005 + 280 * 10_010);
    expect(r.averagePaise).toBe(10_008); // 100.078 → ₹100.08
    expect(r.versusLtpPaise).toBe(3_900); // ₹39.00 more than 500 × ₹100.00
    expect(r.sentence).toContain('220 at ₹100.05, then 280 at ₹100.10');
    expect(r.sentence).toContain('₹39.00 more paid');
  });

  it('a market sell of 500 hits the first bid and part of the second, receiving less than LTP', () => {
    const r = walkBook(DEMO_BOOK, 'SELL', 500);
    expect(r.taken.map((t) => [t.level.pricePaise, t.quantity])).toEqual([
      [10_000, 310],
      [9_995, 190],
    ]);
    expect(r.averagePaise).toBe(9_998); // 99.981 → ₹99.98
    expect(r.versusLtpPaise).toBe(950); // ₹9.50 less than LTP
    expect(r.sentence).toContain('₹9.50 less received');
  });

  it('a big order walks deep into the book; a bigger one than the book runs out and says so', () => {
    const r = walkBook(DEMO_BOOK, 'BUY', 3_000);
    expect(r.taken).toHaveLength(5);
    expect(r.filled).toBe(3_000);
    expect(r.averagePaise).toBeGreaterThan(10_010);
    const huge = walkBook(DEMO_BOOK, 'BUY', 10_000);
    expect(huge.filled).toBe(5_260);
    expect(huge.sentence).toContain('4740 shares were left unfilled');
  });

  it('every quantity the page offers fills completely on both sides', () => {
    for (const q of DEMO_QUANTITIES) {
      expect(walkBook(DEMO_BOOK, 'BUY', q).filled).toBe(q);
      expect(walkBook(DEMO_BOOK, 'SELL', q).filled).toBe(q);
    }
  });

  it('rejects a nonsense quantity', () => {
    expect(() => walkBook(DEMO_BOOK, 'BUY', 0)).toThrow(RangeError);
    expect(() => walkBook(DEMO_BOOK, 'BUY', 1.5)).toThrow(RangeError);
  });
});
