/**
 * Everything the trade window shows below the quantity box (Charter §13),
 * computed once here so the preview on screen and the numbers the server
 * writes are the same function of the same inputs.
 *
 * Pure. Runs on the client as you type and on the server at placement.
 */

import { affordability, breakEvenPrice, calculateCharges, type Affordability } from '@/lib/charges/engine';
import type { ChargeBreakdown, ChargeRates, Exchange, Product, Side } from '@/lib/charges/types';
import { add, ratioBps, sub, type Paise } from '@/lib/money';
import { fillPrice, modelledBook, slippageCost, type Fill, type ModelledBook } from './fill';

export interface PreviewInput {
  side: Side;
  product: Product;
  exchange: Exchange;
  quantity: number;
  ltpPaise: Paise;
  rates: ChargeRates;
  cashPaise: Paise;
  dpAlreadyChargedToday?: boolean;
}

export interface OrderPreview {
  fill: Fill;
  turnoverPaise: Paise;
  slippageCostPaise: Paise;
  charges: ChargeBreakdown;
  /** Buys: what leaves the account. Sells: what arrives, net of charges. */
  netPaise: Paise;
  breakEvenPaise: Paise;
  /** Break-even distance from the fill, in basis points. Positive means "price must rise". */
  breakEvenBps: number;
  chargesBps: number;
  affordability: Affordability;
  /** Bid / ask as the slippage model implies them; the side this order takes is `fill.fillPaise`. */
  book: ModelledBook;
}

export function buildOrderPreview(input: PreviewInput): OrderPreview {
  const fill = fillPrice(input.ltpPaise, input.side, input.rates.slippageBps);
  const leg = {
    side: input.side,
    product: input.product,
    exchange: input.exchange,
    quantity: input.quantity,
    pricePaise: fill.fillPaise,
    dpAlreadyChargedToday: input.dpAlreadyChargedToday ?? false,
  };
  const charges = calculateCharges(leg, input.rates);
  const breakEvenPaise = breakEvenPrice(leg, input.rates, fill.tickPaise);
  const netPaise = input.side === 'BUY' ? add(charges.turnoverPaise, charges.totalPaise) : sub(charges.turnoverPaise, charges.totalPaise);

  return {
    fill,
    turnoverPaise: charges.turnoverPaise,
    slippageCostPaise: slippageCost(fill, input.quantity),
    charges,
    netPaise,
    breakEvenPaise,
    breakEvenBps: ratioBps(sub(breakEvenPaise, fill.fillPaise), fill.fillPaise),
    chargesBps: ratioBps(charges.totalPaise, charges.turnoverPaise),
    affordability: affordability(input.cashPaise, charges, input.side),
    book: modelledBook(input.ltpPaise, input.rates.slippageBps),
  };
}
