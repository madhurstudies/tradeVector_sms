/**
 * Marking an open position to the last price — the numbers on the Positions
 * and Holdings screens. Pure.
 *
 * Two P&L figures, on purpose. `unrealisedGross` is what every broker app
 * shows: (LTP − average) × quantity. `netIfClosedNow` is what this project
 * exists to show: sell the lot at the LTP through the same fill and charge
 * model an order would use, subtract the charges already paid, and see what
 * would actually reach the ledger. The gap between the two is the cost of
 * doing business.
 */

import type { ChargeRates, Exchange, Product } from '@/lib/charges/types';
import type { Quote } from '@/lib/market/provider';
import { ZERO, ratioBps, sub, times, type Paise } from '@/lib/money';
import { buildOrderPreview, type OrderPreview } from './preview';

export interface MarkInput {
  quantity: number;
  avgEntryPaise: Paise;
  /** Charges already paid on this position — entry legs and any partial exits. */
  totalChargesPaise: Paise;
  product: Product;
  exchange: Exchange;
  plannedSlPaise: Paise | null;
  plannedTargetPaise: Paise | null;
}

export interface PositionMark {
  investedPaise: Paise;
  currentValuePaise: Paise;
  unrealisedGrossPaise: Paise;
  /** Gross as a percentage of what was invested. */
  unrealisedPct: number;
  /** (LTP − previous close) × quantity; null when the quote has no previous close. */
  dayChangePaise: Paise | null;
  /** The exit the trade window would place right now. */
  exit: OrderPreview;
  /**
   * Proceeds net of exit charges, minus cost, minus charges already paid.
   * For a position that has been partly sold this counts every charge paid
   * so far against the remaining lot — conservative, never flattering.
   */
  netIfClosedNowPaise: Paise;
  /** What the round trip costs in charges alone: entry paid + exit estimated. */
  totalChargesIfClosedPaise: Paise;
  plan: {
    slDistancePct: number | null;
    targetDistancePct: number | null;
    /** The price is already through the stop or the target — nothing automated in v0.1, so say it loudly. */
    slBreached: boolean;
    targetReached: boolean;
  };
}

export function markPosition(p: MarkInput, quote: Quote, rates: ChargeRates, dpAlreadyChargedToday = false): PositionMark {
  const investedPaise = times(p.avgEntryPaise, p.quantity);
  const currentValuePaise = times(quote.ltpPaise, p.quantity);
  const unrealisedGrossPaise = sub(currentValuePaise, investedPaise);
  const exit = buildOrderPreview({
    side: 'SELL',
    product: p.product,
    exchange: p.exchange,
    quantity: p.quantity,
    ltpPaise: quote.ltpPaise,
    rates,
    cashPaise: ZERO,
    dpAlreadyChargedToday,
  });
  const netIfClosedNowPaise = sub(sub(exit.netPaise, investedPaise), p.totalChargesPaise);

  return {
    investedPaise,
    currentValuePaise,
    unrealisedGrossPaise,
    unrealisedPct: investedPaise === 0 ? 0 : ratioBps(unrealisedGrossPaise, investedPaise) / 100,
    dayChangePaise: quote.prevClosePaise === null ? null : times(sub(quote.ltpPaise, quote.prevClosePaise), p.quantity),
    exit,
    netIfClosedNowPaise,
    totalChargesIfClosedPaise: sub(unrealisedGrossPaise, netIfClosedNowPaise),
    plan: {
      slDistancePct: p.plannedSlPaise === null ? null : ratioBps(sub(p.plannedSlPaise, quote.ltpPaise), quote.ltpPaise) / 100,
      targetDistancePct: p.plannedTargetPaise === null ? null : ratioBps(sub(p.plannedTargetPaise, quote.ltpPaise), quote.ltpPaise) / 100,
      slBreached: p.plannedSlPaise !== null && quote.ltpPaise <= p.plannedSlPaise,
      targetReached: p.plannedTargetPaise !== null && quote.ltpPaise >= p.plannedTargetPaise,
    },
  };
}
