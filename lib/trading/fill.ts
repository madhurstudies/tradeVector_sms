/**
 * The v0.1 fill model (Charter §5.3, decisions 1 and 3).
 *
 * A market order fills at the delayed LTP moved against you by the profile's
 * slippage, then rounded onto the scrip's tick in the direction that costs
 * you: buys round up, sells round down. "Nearest" would flatter the trader
 * half the time; a simulator that flatters is the thing this project exists
 * to avoid.
 */

import type { Side } from '@/lib/charges/types';
import { tickPaiseFor } from '@/lib/market/tick';
import { abs, add, bpsOf, ratioBps, roundToUnit, sub, times, type Paise } from '@/lib/money';

export interface Fill {
  fillPaise: Paise;
  tickPaise: Paise;
  /** Per share, what the slip plus the tick cost you against the LTP. Never negative. */
  slipPerSharePaise: Paise;
}

export function fillPrice(ltpPaise: Paise, side: Side, slippageBps: number): Fill {
  if (!Number.isInteger(ltpPaise) || ltpPaise <= 0) {
    throw new RangeError(`ltpPaise must be a positive integer, got ${ltpPaise}`);
  }
  if (!Number.isFinite(slippageBps) || slippageBps < 0) {
    throw new RangeError(`slippageBps must be a non-negative number, got ${slippageBps}`);
  }
  const tickPaise = tickPaiseFor(ltpPaise);
  const slip = bpsOf(ltpPaise, slippageBps);
  const fillPaise =
    side === 'BUY' ? roundToUnit(add(ltpPaise, slip), tickPaise, 'up') : roundToUnit(sub(ltpPaise, slip), tickPaise, 'down');
  return { fillPaise, tickPaise, slipPerSharePaise: abs(sub(fillPaise, ltpPaise)) };
}

/** The whole order's slippage cost: what you paid or gave up versus filling at LTP. */
export function slippageCost(fill: Fill, quantity: number): Paise {
  return times(fill.slipPerSharePaise, quantity);
}

/**
 * The two-sided quote the fill model implies (Charter §5.3): the bid is where
 * a market sell fills, the ask where a market buy fills, and the spread is
 * the gap. The delayed feed carries no order book, so this is a MODEL of one
 * — the slippage setting playing the part of half the spread — and the UI
 * says so. When a source with real depth arrives, this is what it replaces.
 */
export interface ModelledBook {
  bidPaise: Paise;
  askPaise: Paise;
  spreadPaise: Paise;
  /** Spread as basis points of the LTP. */
  spreadBps: number;
  tickPaise: Paise;
}

export function modelledBook(ltpPaise: Paise, slippageBps: number): ModelledBook {
  const bid = fillPrice(ltpPaise, 'SELL', slippageBps);
  const ask = fillPrice(ltpPaise, 'BUY', slippageBps);
  const spreadPaise = sub(ask.fillPaise, bid.fillPaise);
  return { bidPaise: bid.fillPaise, askPaise: ask.fillPaise, spreadPaise, spreadBps: ratioBps(spreadPaise, ltpPaise), tickPaise: bid.tickPaise };
}
