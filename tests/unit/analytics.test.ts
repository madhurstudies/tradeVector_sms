import { describe, expect, it } from 'vitest';

import { computeAnalytics, edgeOf, type ClosedTradeInput } from '@/lib/analytics/compute';
import { paise } from '@/lib/money';

/** A closed position with sensible defaults; override what the case is about. */
function trade(over: Partial<Omit<ClosedTradeInput, 'netPaise'>> & { positionId: number; netPaise: number }): ClosedTradeInput {
  const closedAt = over.closedAt ?? new Date(`2026-09-${String(10 + (over.positionId % 10)).padStart(2, '0')}T14:00:00+05:30`);
  const openedAt = over.openedAt ?? new Date(closedAt.getTime() - 3 * 3600_000);
  return {
    product: 'CNC',
    tradeStyle: 'INTRADAY',
    openedAt,
    closedAt,
    holdingPeriodSec: Math.round((closedAt.getTime() - openedAt.getTime()) / 1000),
    grossPaise: paise(over.netPaise + 7_500),
    chargesPaise: paise(7_500),
    dpChargesPaise: paise(1_534),
    turnoverPaise: paise(12_000_000),
    rMultiple: null,
    exitReason: 'MANUAL',
    hadPlan: false,
    slWidened: false,
    setupTag: null,
    conviction: null,
    emotionPre: null,
    mistakes: [],
    ...over,
    netPaise: paise(over.netPaise),
  };
}

describe('edgeOf (Charter §15.1)', () => {
  it('is all nulls and zeros with no trades', () => {
    const e = edgeOf([]);
    expect(e).toMatchObject({ trades: 0, wins: 0, losses: 0, winRatePct: null, expectancyPaise: null, profitFactor: null, requiredWinRatePct: null, maxDrawdownPaise: 0, maxConsecutiveLosses: 0 });
  });

  it('win rate, average win and loss, expectancy, profit factor, required win rate', () => {
    // Three wins of ₹1,000, two losses of ₹500: WR 60 %, avgWin 1,000, avgLoss 500.
    const e = edgeOf([trade({ positionId: 1, netPaise: 100_000 }), trade({ positionId: 2, netPaise: 100_000 }), trade({ positionId: 3, netPaise: 100_000 }), trade({ positionId: 4, netPaise: -50_000 }), trade({ positionId: 5, netPaise: -50_000 })]);
    expect(e.winRatePct).toBe(60);
    expect(e.avgWinPaise).toBe(100_000);
    expect(e.avgLossPaise).toBe(50_000);
    expect(e.expectancyPaise).toBe(40_000); // 0.6 × 1,000 − 0.4 × 500 = ₹400
    expect(e.profitFactor).toBe(3); // 3,000 ÷ 1,000
    expect(e.requiredWinRatePct).toBeCloseTo(33.33, 1); // payoff 2 → 1/(1+2)
    expect(e.flat).toBe(0);
  });

  it('drawdown is the deepest peak-to-trough on the cumulative net curve; streak is the longest run of losses', () => {
    const e = edgeOf([
      trade({ positionId: 1, netPaise: 100_000, closedAt: new Date('2026-09-10T10:00:00+05:30') }),
      trade({ positionId: 2, netPaise: 50_000, closedAt: new Date('2026-09-10T11:00:00+05:30') }), // peak 1,500
      trade({ positionId: 3, netPaise: -70_000, closedAt: new Date('2026-09-10T12:00:00+05:30') }),
      trade({ positionId: 4, netPaise: -60_000, closedAt: new Date('2026-09-10T13:00:00+05:30') }), // trough 200 → dd 1,300
      trade({ positionId: 5, netPaise: 0, closedAt: new Date('2026-09-10T13:30:00+05:30') }), // flat keeps the streak alive
      trade({ positionId: 6, netPaise: -10_000, closedAt: new Date('2026-09-10T14:00:00+05:30') }), // dd 1,400, streak 3
      trade({ positionId: 7, netPaise: 200_000, closedAt: new Date('2026-09-10T15:00:00+05:30') }),
    ]);
    expect(e.maxDrawdownPaise).toBe(140_000);
    expect(e.maxConsecutiveLosses).toBe(3);
    expect(e.flat).toBe(1);
  });

  it('expectancy in R averages only the trades that had a stop', () => {
    const e = edgeOf([trade({ positionId: 1, netPaise: 1, rMultiple: 2 }), trade({ positionId: 2, netPaise: -1, rMultiple: -1 }), trade({ positionId: 3, netPaise: 5 })]);
    expect(e.expectancyR).toBe(0.5);
    expect(e.rTrades).toBe(2);
  });
});

describe('computeAnalytics (Charter §15.2, §15.3)', () => {
  const t1 = trade({ positionId: 1, netPaise: -2_000, grossPaise: paise(5_500), chargesPaise: paise(7_500), setupTag: 'breakout', conviction: 4, emotionPre: 'calm', hadPlan: true, exitReason: 'TP_HIT', rMultiple: 1.2, openedAt: new Date('2026-09-14T10:15:00+05:30'), closedAt: new Date('2026-09-14T14:00:00+05:30') }); // fooled by charges
  const t2 = trade({ positionId: 2, netPaise: 150_000, setupTag: 'breakout', conviction: 4, emotionPre: 'calm', hadPlan: true, exitReason: 'TP_HIT', rMultiple: 2.5, openedAt: new Date('2026-09-15T10:30:00+05:30'), closedAt: new Date('2026-09-15T12:00:00+05:30'), tradeStyle: 'INTRADAY' });
  const t3 = trade({ positionId: 3, netPaise: -90_000, setupTag: 'news', conviction: 2, emotionPre: 'fomo', hadPlan: true, slWidened: true, exitReason: 'SL_HIT', rMultiple: -1.6, mistakes: ['moved_sl', 'chased_entry'], openedAt: new Date('2026-09-15T12:10:00+05:30'), closedAt: new Date('2026-09-15T15:00:00+05:30') }); // revenge: 10 min after t… no — after a WIN. Not revenge.
  const t4 = trade({ positionId: 4, netPaise: -40_000, setupTag: 'news', conviction: 2, emotionPre: 'revenge', hadPlan: false, exitReason: 'AUTO_SQUAREOFF', mistakes: ['moved_sl'], openedAt: new Date('2026-09-15T15:10:00+05:30'), closedAt: new Date('2026-09-15T15:40:00+05:30'), tradeStyle: 'INTRADAY' }); // opened 10 min after t3's loss → revenge
  const t5 = trade({ positionId: 5, netPaise: 300_000, setupTag: 'trend', conviction: 5, emotionPre: 'confident', hadPlan: true, exitReason: 'MANUAL', rMultiple: 3, tradeStyle: 'SWING', openedAt: new Date('2026-09-08T10:00:00+05:30'), closedAt: new Date('2026-09-16T11:00:00+05:30') });
  const all = [t1, t2, t3, t4, t5];

  it('the headline is the net expectancy per trade over every closed position', () => {
    const a = computeAnalytics(all);
    expect(a.trades).toBe(5);
    expect(a.headline.netPaise).toBe(318_000);
    expect(a.headline.expectancyPaise).toBe(63_600);
    expect(a.headline.chargesPaise).toBe(7_500 * 5);
  });

  it('cost: charges as % of gross and turnover, DP total, the killer list, by style', () => {
    const a = computeAnalytics(all);
    expect(a.cost.grossPaise).toBe(318_000 + 7_500 * 5);
    expect(a.cost.chargesPctOfGross).toBeCloseTo((37_500 / 355_500) * 100, 6);
    expect(a.cost.chargesPctOfTurnover).toBeCloseTo((37_500 / 60_000_000) * 100, 6);
    expect(a.cost.dpChargesPaise).toBe(1_534 * 5);
    expect(a.cost.fooledByCharges).toEqual([{ positionId: 1, grossPaise: 5_500, netPaise: -2_000, chargesPaise: 7_500 }]);
    expect(a.cost.byStyle.map((s) => [s.style, s.trades])).toEqual([['INTRADAY', 4], ['SWING', 1]]);
  });

  it('behaviour: disposition, stop and plan adherence, revenge, buckets, mistakes', () => {
    const a = computeAnalytics(all);
    const b = a.behaviour;
    // Winners held 1.5 h and 8 d 1 h; losers 3.75 h, 2.83 h, 0.5 h → ratio < 1 (here, cutting losers).
    expect(b.avgHoldWinnersSec).toBeGreaterThan(b.avgHoldLosersSec!);
    expect(b.dispositionRatio!).toBeLessThan(1);
    expect(b.plannedTrades).toBe(4);
    expect(b.stopAdherencePct).toBe(75); // t3 widened
    expect(b.planAdherencePct).toBe(75); // t1, t2 TP; t3 SL; t5 manual
    expect(b.revenge).toEqual({ trades: 1, sharePct: 20, winRatePct: 0, baselineWinRatePct: 40 });
    expect(b.byConviction.map((x) => [x.key, x.trades, x.wins])).toEqual([['2', 2, 0], ['4', 2, 1], ['5', 1, 1]]);
    expect(b.byEmotion.find((x) => x.key === 'fomo')).toMatchObject({ trades: 1, netPaise: -90_000, winRatePct: 0 });
    expect(b.bySetup.find((x) => x.key === 'breakout')).toMatchObject({ trades: 2, netPaise: 148_000, expectancyPaise: 74_000, avgR: 1.85 });
    expect(b.byExitReason.map((x) => x.key)).toEqual(['TP_HIT', 'SL_HIT', 'MANUAL', 'AUTO_SQUAREOFF']);
    expect(b.byHourOfEntry.map((x) => x.key)).toEqual(['10:00', '12:00', '15:00']);
    expect(b.byWeekday.map((x) => [x.key, x.trades])).toEqual([['Mon', 1], ['Tue', 4]]); // 14 Sep Mon; 8 Sep and 15 Sep are Tuesdays
    expect(b.mistakes).toEqual([{ tag: 'moved_sl', count: 2 }, { tag: 'chased_entry', count: 1 }]);
    expect(b.overtrading.days).toBe(3);
    expect(b.overtrading.correlation).toBeNull(); // fewer than five days
  });

  it('edge by style and the two-line curve', () => {
    const a = computeAnalytics(all);
    expect(a.edgeByStyle.map((s) => s.style)).toEqual(['INTRADAY', 'SWING']);
    expect(a.edgeByStyle[0]!.edge.trades).toBe(4);
    expect(a.curve.map((c) => c.positionId)).toEqual([1, 2, 3, 4, 5]); // by close time
    expect(a.curve[4]!.cumNetPaise).toBe(318_000);
    expect(a.curve[4]!.cumGrossPaise).toBe(355_500);
  });

  it('is empty-safe and JSON-safe', () => {
    const a = computeAnalytics([]);
    expect(a.trades).toBe(0);
    expect(a.headline.expectancyPaise).toBeNull();
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
  });
});
