/**
 * Tick size (docs/DECISIONS.md, decision 1). NSE circular effective
 * 10 June 2024: securities priced below ₹250 tick in ₹0.01, others in
 * ₹0.05, reviewed monthly on the last trading day's close. BSE follows the
 * same bands. v0.1 derives the tick from the price it is given — the
 * previous close where one exists — rather than persisting a monthly review.
 */

import { paise, type Paise } from '@/lib/money';

export const TICK_BELOW_250 = paise(1);
export const TICK_DEFAULT = paise(5);
const THRESHOLD_PAISE = 25_000; // ₹250

export function tickPaiseFor(pricePaise: Paise | null | undefined): Paise {
  if (pricePaise === null || pricePaise === undefined || pricePaise <= 0) return TICK_DEFAULT;
  return pricePaise < THRESHOLD_PAISE ? TICK_BELOW_250 : TICK_DEFAULT;
}
