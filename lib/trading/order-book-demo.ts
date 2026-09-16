/**
 * A make-believe order book for the bid/ask explainer, and the arithmetic of
 * walking it with a market order. Pure and deterministic so the page can be
 * tested without a browser. Not market data: the numbers are chosen to make
 * the lesson visible (a ₹0.05 tick, a one-tick spread, thin top levels).
 */

import { ZERO, add, divRound, formatPaise, paise, sub, times, type Paise } from '@/lib/money';

export interface BookLevel {
  pricePaise: Paise;
  quantity: number;
  orders: number;
}

export interface DemoBook {
  /** Best ask first (lowest price a seller will take). */
  asks: BookLevel[];
  /** Best bid first (highest price a buyer will pay). */
  bids: BookLevel[];
  ltpPaise: Paise;
}

export const DEMO_BOOK: DemoBook = {
  asks: [
    { pricePaise: paise(10_005), quantity: 220, orders: 4 },
    { pricePaise: paise(10_010), quantity: 540, orders: 9 },
    { pricePaise: paise(10_015), quantity: 800, orders: 12 },
    { pricePaise: paise(10_020), quantity: 1_200, orders: 15 },
    { pricePaise: paise(10_025), quantity: 2_500, orders: 31 },
  ],
  bids: [
    { pricePaise: paise(10_000), quantity: 310, orders: 6 },
    { pricePaise: paise(9_995), quantity: 650, orders: 8 },
    { pricePaise: paise(9_990), quantity: 900, orders: 11 },
    { pricePaise: paise(9_985), quantity: 1_500, orders: 17 },
    { pricePaise: paise(9_980), quantity: 2_000, orders: 26 },
  ],
  ltpPaise: paise(10_000),
};

export const DEMO_QUANTITIES = [100, 500, 3_000] as const;

export interface Taken {
  level: BookLevel;
  quantity: number;
}

export interface WalkResult {
  side: 'BUY' | 'SELL';
  requested: number;
  filled: number;
  /** Levels consumed, best first, with how much of each was taken. */
  taken: Taken[];
  turnoverPaise: Paise;
  /** Average price paid or received per share. */
  averagePaise: Paise;
  /** What the order cost versus filling every share at the LTP. Positive = worse than LTP. */
  versusLtpPaise: Paise;
  /** The whole order, in words. */
  sentence: string;
}

/** Fill a market order against the book, best level first, until the quantity is done or the book runs out. */
export function walkBook(book: DemoBook, side: 'BUY' | 'SELL', requested: number): WalkResult {
  if (!Number.isInteger(requested) || requested <= 0) throw new RangeError(`quantity must be a positive integer, got ${requested}`);
  const levels = side === 'BUY' ? book.asks : book.bids;
  let remaining = requested;
  let turnoverPaise: Paise = ZERO;
  const taken: Taken[] = [];
  for (const level of levels) {
    if (remaining === 0) break;
    const quantity = Math.min(remaining, level.quantity);
    taken.push({ level, quantity });
    turnoverPaise = add(turnoverPaise, times(level.pricePaise, quantity));
    remaining -= quantity;
  }
  const filled = requested - remaining;
  const averagePaise = filled === 0 ? book.ltpPaise : divRound(turnoverPaise, filled);
  const atLtp = times(book.ltpPaise, filled);
  const versusLtpPaise = side === 'BUY' ? sub(turnoverPaise, atLtp) : sub(atLtp, turnoverPaise);
  const verb = side === 'BUY' ? 'bought' : 'sold';
  const levelsText = taken.map((t) => `${t.quantity} at ${formatPaise(t.level.pricePaise)}`).join(', then ');
  const partial = remaining > 0 ? ` The book ran out: ${remaining} shares were left unfilled.` : '';
  const sentence = `You ${verb} ${filled} shares — ${levelsText} — for an average of ${formatPaise(averagePaise)} each. Against the last traded price of ${formatPaise(book.ltpPaise)}, that is ${formatPaise(versusLtpPaise)} ${side === 'BUY' ? 'more paid' : 'less received'} in total.${partial}`;
  return { side, requested, filled, taken, turnoverPaise, averagePaise, versusLtpPaise, sentence };
}

export function spreadOf(book: DemoBook): { spreadPaise: Paise; bestBidPaise: Paise; bestAskPaise: Paise } {
  const bestBidPaise = book.bids[0]!.pricePaise;
  const bestAskPaise = book.asks[0]!.pricePaise;
  return { spreadPaise: sub(bestAskPaise, bestBidPaise), bestBidPaise, bestAskPaise };
}
