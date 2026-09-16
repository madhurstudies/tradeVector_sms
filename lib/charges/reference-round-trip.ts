/**
 * The charter's reference round trip (§4.2, Appendix A): 100 shares bought
 * at ₹1,000 and sold at ₹1,010, intraday, NSE. Zerodha's calculator says
 * ₹82.72 in charges and ₹917.28 net on the ₹1,000 gross. The settings page
 * recomputes it with whatever profile is active, so an edit shows its effect
 * on a number you can check against the broker's own calculator.
 */

import { paise } from '@/lib/money';
import type { TradeLeg } from './types';

export const REFERENCE_ENTRY: TradeLeg = { side: 'BUY', product: 'MIS', exchange: 'NSE', quantity: 100, pricePaise: paise(100_000) };
export const REFERENCE_EXIT: TradeLeg = { ...REFERENCE_ENTRY, side: 'SELL', pricePaise: paise(101_000) };
export const REFERENCE_TOTAL_PAISE = paise(8272);
