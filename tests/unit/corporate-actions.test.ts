import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseYahooEvents } from '@/lib/market/yahoo';
import { paise } from '@/lib/money';
import { GAP_FLAG_BPS, looksLikeCorporateAction, overnightGapBps, quantityFactor, rescalePosition } from '@/lib/trading/corporate-actions';

const fixture = (name: string) => JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/yahoo', name), 'utf8')) as unknown;

describe('corporate actions (Charter §6)', () => {
  it('reads Yahoo’s events: RELIANCE’s 1:1 bonus arrives as a 2:1 split, dividends per share, sorted by ex-date', () => {
    const events = parseYahooEvents(fixture('reliance-events-2y.json'));
    const split = events.find((e) => e.actionType === 'SPLIT');
    expect(split).toEqual({ actionType: 'SPLIT', exDate: '2024-10-28', ratioFrom: 1, ratioTo: 2 });
    const dividends = events.filter((e) => e.actionType === 'DIVIDEND');
    expect(dividends.length).toBeGreaterThanOrEqual(2);
    expect(dividends[0]).toMatchObject({ exDate: '2025-08-14', amountPaise: 550 });
    for (let i = 1; i < events.length; i++) expect(events[i]!.exDate >= events[i - 1]!.exDate).toBe(true);
    expect(parseYahooEvents({ chart: { result: [{ meta: {} }] } })).toEqual([]);
    expect(parseYahooEvents(null)).toEqual([]);
    // Malformed entries are skipped, a 1:1 "split" is not a split.
    expect(parseYahooEvents({ chart: { result: [{ events: { splits: { a: { date: 1, numerator: 1, denominator: 1 }, b: { date: 'x', numerator: 2, denominator: 1 } }, dividends: { c: { date: 1, amount: -1 } } } }] } })).toEqual([]);
  });

  it('turns exchange ratios into quantity factors: split 1:5 → ×5, bonus 1:2 → ×1.5, bonus 1:1 → ×2', () => {
    expect(quantityFactor({ actionType: 'SPLIT', ratioFrom: 1, ratioTo: 5 })).toEqual({ num: 5, den: 1 });
    expect(quantityFactor({ actionType: 'SPLIT', ratioFrom: 1, ratioTo: 2 })).toEqual({ num: 2, den: 1 });
    expect(quantityFactor({ actionType: 'BONUS', ratioFrom: 1, ratioTo: 2 })).toEqual({ num: 3, den: 2 });
    expect(quantityFactor({ actionType: 'BONUS', ratioFrom: 1, ratioTo: 1 })).toEqual({ num: 2, den: 1 });
    expect(quantityFactor({ actionType: 'DIVIDEND', ratioFrom: null, ratioTo: null })).toBeNull();
    expect(quantityFactor({ actionType: 'SPLIT', ratioFrom: 0, ratioTo: 5 })).toBeNull();
  });

  it('rescales a position: more shares, the same money, the plan scaled with the price, fractions floored', () => {
    // 100 @ ₹2,400 with SL ₹2,300 and target ₹2,600; 1:5 split.
    const r = rescalePosition({ quantity: 100, avgEntryPaise: paise(240_000), plannedSlPaise: paise(230_000), plannedTargetPaise: paise(260_000) }, { num: 5, den: 1 });
    expect(r).toEqual({ quantity: 500, avgEntryPaise: 48_000, plannedSlPaise: 46_000, plannedTargetPaise: 52_000, riskPerSharePaise: 2_000 });
    // 33 shares, bonus 1:2 → 49 (the half share is paid in cash by the real company); the average keeps the money.
    const b = rescalePosition({ quantity: 33, avgEntryPaise: paise(100_000), plannedSlPaise: null, plannedTargetPaise: null }, { num: 3, den: 2 });
    expect(b.quantity).toBe(49);
    expect(b.avgEntryPaise).toBe(67_347); // 33,00,000 ÷ 49 = 67,346.94 → 67,347
    expect(b.plannedSlPaise).toBeNull();
    expect(b.riskPerSharePaise).toBeNull();
    expect(() => rescalePosition({ quantity: 1, avgEntryPaise: paise(100), plannedSlPaise: null, plannedTargetPaise: null }, { num: 1, den: 3 })).toThrow(RangeError);
  });

  it('rescales only the shares held before the ex-date: 10 bought before + 10 after a 1:2 split → 30, the money unchanged', () => {
    // 10 @ ₹1,258.15 pre-split + 10 @ ₹630 post-split = 20 @ ₹944.075 → ₹944.08 average; cost 20 × 94,408 = 18,88,160 p.
    const m = rescalePosition({ quantity: 20, avgEntryPaise: paise(94_408), plannedSlPaise: paise(123_000), plannedTargetPaise: null }, { num: 2, den: 1 }, 10);
    expect(m.quantity).toBe(30);
    expect(m.avgEntryPaise).toBe(62_939); // 18,88,160 ÷ 30 = 62,938.67
    expect(m.plannedSlPaise).toBe(61_500); // a price: halves whatever the share count did
    expect(m.riskPerSharePaise).toBe(1_439);
    // Nothing held before the ex-date: nothing to rescale.
    expect(rescalePosition({ quantity: 10, avgEntryPaise: paise(63_000), plannedSlPaise: null, plannedTargetPaise: null }, { num: 2, den: 1 }, 0)).toMatchObject({ quantity: 10, avgEntryPaise: 63_000 });
  });

  it('flags a 25 % overnight gap as a probable corporate action, and nothing smaller', () => {
    expect(GAP_FLAG_BPS).toBe(2_500);
    expect(overnightGapBps({ dayOpenPaise: paise(48_000), prevClosePaise: paise(240_000) })).toBeCloseTo(-8_000, 0);
    expect(looksLikeCorporateAction({ dayOpenPaise: paise(48_000), prevClosePaise: paise(240_000) })).toBe(true);
    expect(looksLikeCorporateAction({ dayOpenPaise: paise(180_000), prevClosePaise: paise(240_000) })).toBe(true); // exactly −25 %
    expect(looksLikeCorporateAction({ dayOpenPaise: paise(200_000), prevClosePaise: paise(240_000) })).toBe(false);
    expect(looksLikeCorporateAction({ dayOpenPaise: null, prevClosePaise: paise(240_000) })).toBe(false);
    expect(overnightGapBps({ dayOpenPaise: paise(1), prevClosePaise: null })).toBeNull();
  });
});
