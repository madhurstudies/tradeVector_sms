import { describe, expect, it } from 'vitest';

import { paise } from '@/lib/money';
import { headline } from '@/lib/trading/headline';

const base = { realisedPnlPaise: paise(0), grossPnlPaise: paise(0), totalChargesPaise: paise(0), closedCount: 0, winCount: 0, tradeCount: 0 };

describe('headline — the five numbers', () => {
  it('says "no trades yet" on an empty account', () => {
    const h = headline(base);
    expect(h).toMatchObject({ netPnlPaise: 0, chargesPaise: 0, chargesPctOfGross: null, chargesCaption: 'no trades yet', winRatePct: null, winCaption: 'no closed positions yet', tradeCount: 0 });
  });

  it('with only open positions, explains why charges read zero', () => {
    expect(headline({ ...base, tradeCount: 2 }).chargesCaption).toBe('on closed positions; open ones count when they close');
  });

  it('charges as a share of gross, win rate, trade count', () => {
    // Two closed positions: +₹2,060 gross / ₹157.11 charges → +₹1,902.89 net; −₹65 gross / ₹150 charges → −₹215
    const h = headline({ realisedPnlPaise: paise(168_789), grossPnlPaise: paise(199_500), totalChargesPaise: paise(30_711), closedCount: 2, winCount: 1, tradeCount: 4 });
    expect(h.chargesPctOfGross).toBeCloseTo(15.39, 2);
    expect(h.chargesCaption).toBe('15.4% of gross P&L');
    expect(h.winRatePct).toBe(50);
    expect(h.winCaption).toBe('1 of 2 closed positions net positive');
    expect(h.tradeCount).toBe(4);
  });

  it('calls out charges that ate the whole profit', () => {
    const h = headline({ realisedPnlPaise: paise(-5000), grossPnlPaise: paise(10_000), totalChargesPaise: paise(15_000), closedCount: 1, winCount: 0, tradeCount: 2 });
    expect(h.chargesPctOfGross).toBe(150);
    expect(h.chargesCaption).toBe('150.0% of gross — charges ate the whole profit');
    expect(h.winRatePct).toBe(0);
  });

  it('on a gross loss, shows how much worse the charges made it', () => {
    const h = headline({ realisedPnlPaise: paise(-21_500), grossPnlPaise: paise(-6500), totalChargesPaise: paise(15_000), closedCount: 1, winCount: 0, tradeCount: 2 });
    expect(h.chargesPctOfGross).toBeNull();
    expect(h.chargesCaption).toBe('on a gross loss of 230.8% more');
  });

  it('a break-even gross says so', () => {
    expect(headline({ ...base, closedCount: 1, tradeCount: 2, totalChargesPaise: paise(100), realisedPnlPaise: paise(-100) }).chargesCaption).toBe('gross P&L is zero');
  });
});
