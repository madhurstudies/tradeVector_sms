/**
 * The five numbers (SPRINT week 4 Thursday): total net P&L, total charges
 * paid, charges as a share of gross, win rate, trade count. One page, no
 * charts. Pure over the closed-position aggregates; the wording of each
 * caption is decided here too, so the dashboard has nothing to compute.
 */

import { abs, ratioBps, type Paise } from '@/lib/money';

export interface HeadlineInput {
  realisedPnlPaise: Paise;
  grossPnlPaise: Paise;
  totalChargesPaise: Paise;
  closedCount: number;
  winCount: number;
  tradeCount: number;
}

export interface Headline {
  netPnlPaise: Paise;
  chargesPaise: Paise;
  /** Charges ÷ gross P&L, as a percentage; null when gross is not positive. */
  chargesPctOfGross: number | null;
  chargesCaption: string;
  /** Wins ÷ closed positions, as a percentage; null with nothing closed. */
  winRatePct: number | null;
  winCaption: string;
  tradeCount: number;
}

export function headline(i: HeadlineInput): Headline {
  const chargesPctOfGross = i.grossPnlPaise > 0 ? ratioBps(i.totalChargesPaise, i.grossPnlPaise) / 100 : null;
  const chargesCaption =
    i.closedCount === 0
      ? i.tradeCount > 0
        ? 'on closed positions; open ones count when they close'
        : 'no trades yet'
      : chargesPctOfGross === null
        ? i.grossPnlPaise === 0
          ? 'gross P&L is zero'
          : `on a gross loss of ${formatPct(ratioBps(i.totalChargesPaise, abs(i.grossPnlPaise)) / 100)} more`
        : chargesPctOfGross >= 100
          ? `${formatPct(chargesPctOfGross)} of gross — charges ate the whole profit`
          : `${formatPct(chargesPctOfGross)} of gross P&L`;

  const winRatePct = i.closedCount === 0 ? null : (i.winCount / i.closedCount) * 100;
  const winCaption = i.closedCount === 0 ? 'no closed positions yet' : `${i.winCount} of ${i.closedCount} closed positions net positive`;

  return {
    netPnlPaise: i.realisedPnlPaise,
    chargesPaise: i.totalChargesPaise,
    chargesPctOfGross,
    chargesCaption,
    winRatePct,
    winCaption,
    tradeCount: i.tradeCount,
  };
}

function formatPct(n: number): string {
  return `${n.toFixed(1)}%`;
}
