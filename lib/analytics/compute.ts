/**
 * The analysis dashboard's numbers (Charter §15), computed from closed
 * positions and their entry journals. Pure: rows in, one JSON-able payload
 * out, so the same function serves the page (through the cache), the job
 * and the tests. Money stays in paise; ratios are plain numbers.
 *
 * Everything here is per closed position — the unit a trader thinks in.
 * "Trade" below means a closed position.
 */

import { ZERO, abs, add, divRound, ratioBps, sub, type Paise } from '@/lib/money';
import { istParts } from '@/lib/time/ist';

export interface ClosedTradeInput {
  positionId: number;
  product: 'CNC' | 'MIS';
  tradeStyle: 'INTRADAY' | 'SWING' | 'POSITIONAL' | null;
  openedAt: Date;
  closedAt: Date;
  holdingPeriodSec: number;
  /** Realised gross P&L, before charges. */
  grossPaise: Paise;
  /** Net P&L after every charge (the number that matters). */
  netPaise: Paise;
  chargesPaise: Paise;
  dpChargesPaise: Paise;
  /** Buy + sell turnover of the position's own trades. */
  turnoverPaise: Paise;
  rMultiple: number | null;
  exitReason: 'SL_HIT' | 'TP_HIT' | 'MANUAL' | 'AUTO_SQUAREOFF' | null;
  hadPlan: boolean;
  slWidened: boolean;
  setupTag: string | null;
  conviction: number | null;
  emotionPre: string | null;
  mistakes: string[];
}

export interface Bucket {
  key: string;
  trades: number;
  wins: number;
  winRatePct: number | null;
  netPaise: Paise;
  /** Mean net per trade. */
  expectancyPaise: Paise | null;
  avgR: number | null;
}

export interface EdgeMetrics {
  trades: number;
  wins: number;
  losses: number;
  flat: number;
  winRatePct: number | null;
  avgWinPaise: Paise | null;
  avgLossPaise: Paise | null;
  /** (WR × avgWin) − (LR × avgLoss): the edge in rupees per trade. */
  expectancyPaise: Paise | null;
  /** Mean R-multiple over the trades that had a stop. */
  expectancyR: number | null;
  rTrades: number;
  /** Gross profit ÷ gross loss on net P&L. Null with no losses. */
  profitFactor: number | null;
  /** 1 ÷ (1 + avgWin/avgLoss): the win rate needed to break even at this payoff. */
  requiredWinRatePct: number | null;
  /** Largest peak-to-trough fall of the cumulative net P&L, in paise (≥ 0). */
  maxDrawdownPaise: Paise;
  maxConsecutiveLosses: number;
}

export interface CostMetrics {
  chargesPaise: Paise;
  dpChargesPaise: Paise;
  grossPaise: Paise;
  netPaise: Paise;
  turnoverPaise: Paise;
  chargesPctOfGross: number | null;
  chargesPctOfTurnover: number | null;
  /** Gross-profitable trades that charges turned into losses — the killer list. */
  fooledByCharges: { positionId: number; grossPaise: Paise; netPaise: Paise; chargesPaise: Paise }[];
  byStyle: { style: string; trades: number; chargesPaise: Paise; netPaise: Paise }[];
}

export interface BehaviourMetrics {
  /** avg holding time of losers ÷ avg holding time of winners; > 1.3 = holding losers, cutting winners. */
  dispositionRatio: number | null;
  avgHoldWinnersSec: number | null;
  avgHoldLosersSec: number | null;
  /** % of trades with a stop whose stop was never widened. */
  stopAdherencePct: number | null;
  plannedTrades: number;
  /** % of planned trades that ended at the stop or the target (not by hand, not squared off). */
  planAdherencePct: number | null;
  /** Entries within 30 minutes of a losing close. */
  revenge: { trades: number; sharePct: number | null; winRatePct: number | null; baselineWinRatePct: number | null };
  /** Pearson r between trades-per-day and that day's net P&L, over days with a close. */
  overtrading: { days: number; correlation: number | null };
  byConviction: Bucket[];
  byEmotion: Bucket[];
  bySetup: Bucket[];
  byExitReason: Bucket[];
  byHourOfEntry: Bucket[];
  byWeekday: Bucket[];
  mistakes: { tag: string; count: number }[];
}

export interface AnalyticsPayload {
  version: 1;
  trades: number;
  /** The one number: net expectancy per trade. */
  headline: { expectancyPaise: Paise | null; netPaise: Paise; trades: number; chargesPaise: Paise };
  edge: EdgeMetrics;
  edgeByStyle: { style: string; edge: EdgeMetrics }[];
  cost: CostMetrics;
  behaviour: BehaviourMetrics;
  /** Cumulative net and gross after each close, for the two-line chart. */
  curve: { at: string; positionId: number; netPaise: Paise; grossPaise: Paise; cumNetPaise: Paise; cumGrossPaise: Paise }[];
}

const REVENGE_WINDOW_MS = 30 * 60 * 1000;

function sum(values: readonly Paise[]): Paise {
  return values.reduce<Paise>((acc, v) => add(acc, v), ZERO);
}

function mean(values: readonly Paise[]): Paise | null {
  return values.length === 0 ? null : divRound(sum(values), values.length);
}

function pct(part: number, whole: number): number | null {
  return whole === 0 ? null : (part / whole) * 100;
}

function meanNumber(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}

export function edgeOf(trades: readonly ClosedTradeInput[]): EdgeMetrics {
  const wins = trades.filter((t) => t.netPaise > 0);
  const losses = trades.filter((t) => t.netPaise < 0);
  const flat = trades.length - wins.length - losses.length;
  const avgWin = mean(wins.map((t) => t.netPaise));
  const avgLoss = losses.length === 0 ? null : abs(mean(losses.map((t) => t.netPaise))!);
  const wr = trades.length === 0 ? null : wins.length / trades.length;
  const expectancy = trades.length === 0 ? null : mean(trades.map((t) => t.netPaise));
  const rs = trades.filter((t) => t.rMultiple !== null).map((t) => t.rMultiple!);
  const grossProfit = sum(wins.map((t) => t.netPaise));
  const grossLoss = abs(sum(losses.map((t) => t.netPaise)));
  const profitFactor = grossLoss === 0 ? null : ratioBps(grossProfit, grossLoss) / 10_000;
  const payoff = avgWin !== null && avgLoss !== null && avgLoss > 0 ? ratioBps(avgWin, avgLoss) / 10_000 : null;

  // Drawdown and streaks walk the closes in time order.
  const ordered = [...trades].sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime() || a.positionId - b.positionId);
  let cum: Paise = ZERO;
  let peak: Paise = ZERO;
  let maxDd: Paise = ZERO;
  let streak = 0;
  let maxStreak = 0;
  for (const t of ordered) {
    cum = add(cum, t.netPaise);
    if (cum > peak) peak = cum;
    const dd = sub(peak, cum);
    if (dd > maxDd) maxDd = dd;
    if (t.netPaise < 0) {
      streak += 1;
      if (streak > maxStreak) maxStreak = streak;
    } else if (t.netPaise > 0) {
      streak = 0;
    }
  }

  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    flat,
    winRatePct: wr === null ? null : wr * 100,
    avgWinPaise: avgWin,
    avgLossPaise: avgLoss,
    expectancyPaise: expectancy,
    expectancyR: meanNumber(rs),
    rTrades: rs.length,
    profitFactor,
    requiredWinRatePct: payoff === null ? null : (1 / (1 + payoff)) * 100,
    maxDrawdownPaise: maxDd,
    maxConsecutiveLosses: maxStreak,
  };
}

function bucketise(trades: readonly ClosedTradeInput[], keyOf: (t: ClosedTradeInput) => string | null, order?: readonly string[]): Bucket[] {
  const groups = new Map<string, ClosedTradeInput[]>();
  for (const t of trades) {
    const k = keyOf(t);
    if (k === null) continue;
    const g = groups.get(k) ?? [];
    g.push(t);
    groups.set(k, g);
  }
  const keys = order ? order.filter((k) => groups.has(k)) : [...groups.keys()].sort();
  return keys.map((key) => {
    const g = groups.get(key)!;
    const wins = g.filter((t) => t.netPaise > 0).length;
    const rs = g.filter((t) => t.rMultiple !== null).map((t) => t.rMultiple!);
    return { key, trades: g.length, wins, winRatePct: pct(wins, g.length), netPaise: sum(g.map((t) => t.netPaise)), expectancyPaise: mean(g.map((t) => t.netPaise)), avgR: meanNumber(rs) };
  });
}

const STYLES = ['INTRADAY', 'SWING', 'POSITIONAL'] as const;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function pearson(xs: readonly number[], ys: readonly number[]): number | null {
  const n = xs.length;
  if (n < 5) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - mx;
    const dy = ys[i]! - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

export function computeAnalytics(input: readonly ClosedTradeInput[]): AnalyticsPayload {
  const trades = [...input].sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime() || a.positionId - b.positionId);
  const edge = edgeOf(trades);

  // ── Cost ──
  const chargesPaise = sum(trades.map((t) => t.chargesPaise));
  const grossPaise = sum(trades.map((t) => t.grossPaise));
  const netPaise = sum(trades.map((t) => t.netPaise));
  const turnoverPaise = sum(trades.map((t) => t.turnoverPaise));
  const cost: CostMetrics = {
    chargesPaise,
    dpChargesPaise: sum(trades.map((t) => t.dpChargesPaise)),
    grossPaise,
    netPaise,
    turnoverPaise,
    chargesPctOfGross: grossPaise > 0 ? ratioBps(chargesPaise, grossPaise) / 100 : null,
    chargesPctOfTurnover: turnoverPaise > 0 ? ratioBps(chargesPaise, turnoverPaise) / 100 : null,
    fooledByCharges: trades.filter((t) => t.grossPaise > 0 && t.netPaise < 0).map((t) => ({ positionId: t.positionId, grossPaise: t.grossPaise, netPaise: t.netPaise, chargesPaise: t.chargesPaise })),
    byStyle: STYLES.filter((s) => trades.some((t) => t.tradeStyle === s)).map((style) => {
      const g = trades.filter((t) => t.tradeStyle === style);
      return { style, trades: g.length, chargesPaise: sum(g.map((t) => t.chargesPaise)), netPaise: sum(g.map((t) => t.netPaise)) };
    }),
  };

  // ── Behaviour ──
  const winners = trades.filter((t) => t.netPaise > 0);
  const losers = trades.filter((t) => t.netPaise < 0);
  const avgHoldW = meanNumber(winners.map((t) => t.holdingPeriodSec));
  const avgHoldL = meanNumber(losers.map((t) => t.holdingPeriodSec));
  const planned = trades.filter((t) => t.hadPlan);
  const adhered = planned.filter((t) => !t.slWidened).length;
  const endedOnPlan = planned.filter((t) => t.exitReason === 'SL_HIT' || t.exitReason === 'TP_HIT').length;

  // Revenge: an entry within 30 minutes of a losing close (of any position).
  const lossCloses = losers.map((t) => t.closedAt.getTime()).sort((a, b) => a - b);
  const revenge = trades.filter((t) => {
    const o = t.openedAt.getTime();
    return lossCloses.some((c) => o >= c && o - c <= REVENGE_WINDOW_MS);
  });
  const revengeWins = revenge.filter((t) => t.netPaise > 0).length;

  // Overtrading: per day with a close, count vs net.
  const byDay = new Map<string, { n: number; net: Paise }>();
  for (const t of trades) {
    const p = istParts(t.closedAt);
    const key = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
    const d = byDay.get(key) ?? { n: 0, net: ZERO };
    d.n += 1;
    d.net = add(d.net, t.netPaise);
    byDay.set(key, d);
  }
  const days = [...byDay.values()];

  const behaviour: BehaviourMetrics = {
    dispositionRatio: avgHoldW !== null && avgHoldL !== null && avgHoldW > 0 ? avgHoldL / avgHoldW : null,
    avgHoldWinnersSec: avgHoldW,
    avgHoldLosersSec: avgHoldL,
    stopAdherencePct: pct(adhered, planned.length),
    plannedTrades: planned.length,
    planAdherencePct: pct(endedOnPlan, planned.length),
    revenge: { trades: revenge.length, sharePct: pct(revenge.length, trades.length), winRatePct: pct(revengeWins, revenge.length), baselineWinRatePct: edge.winRatePct },
    overtrading: { days: days.length, correlation: pearson(days.map((d) => d.n), days.map((d) => d.net)) },
    byConviction: bucketise(trades, (t) => (t.conviction === null ? null : String(t.conviction)), ['1', '2', '3', '4', '5']),
    byEmotion: bucketise(trades, (t) => t.emotionPre),
    bySetup: bucketise(trades, (t) => t.setupTag),
    byExitReason: bucketise(trades, (t) => t.exitReason, ['TP_HIT', 'SL_HIT', 'MANUAL', 'AUTO_SQUAREOFF']),
    byHourOfEntry: bucketise(trades, (t) => `${String(istParts(t.openedAt).hour).padStart(2, '0')}:00`),
    byWeekday: bucketise(trades, (t) => WEEKDAYS[(istParts(t.openedAt).weekday + 6) % 7] ?? null, WEEKDAYS),
    mistakes: (() => {
      const counts = new Map<string, number>();
      for (const t of trades) for (const m of t.mistakes) counts.set(m, (counts.get(m) ?? 0) + 1);
      return [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
    })(),
  };

  // ── Curve ──
  let cumNet: Paise = ZERO;
  let cumGross: Paise = ZERO;
  const curve = trades.map((t) => {
    cumNet = add(cumNet, t.netPaise);
    cumGross = add(cumGross, t.grossPaise);
    return { at: t.closedAt.toISOString(), positionId: t.positionId, netPaise: t.netPaise, grossPaise: t.grossPaise, cumNetPaise: cumNet, cumGrossPaise: cumGross };
  });

  return {
    version: 1,
    trades: trades.length,
    headline: { expectancyPaise: edge.expectancyPaise, netPaise, trades: trades.length, chargesPaise },
    edge,
    edgeByStyle: STYLES.filter((s) => trades.some((t) => t.tradeStyle === s)).map((style) => ({ style, edge: edgeOf(trades.filter((t) => t.tradeStyle === style)) })),
    cost,
    behaviour,
    curve,
  };
}


