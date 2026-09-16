/**
 * The charge engine (Charter §4). Pure: plain data in, plain data out. No
 * database, no network, no clock — so it runs identically in the order-window
 * preview on the client and for the authoritative record on the server.
 *
 * Rounding policy — what Zerodha's own calculator does, line by line
 * (zerodha.com/static/js/brokerage.js, verified 15 Sep 2026; see
 * __tests__/reference-cases.ts for the transcription):
 *
 *   · Brokerage, exchange, IPFT, SEBI: rounded half-up to the paisa.
 *   · STT and stamp duty: to the paisa, then to the nearest RUPEE — the
 *     statutory levies are rounded to the rupee on the contract note.
 *   · Exchange txn on NSE is two levies (transaction charge + IPFT), each
 *     rounded, shown as one line. BSE has no IPFT.
 *   · GST is 18 % of the sum of the ROUNDED brokerage + exchange + SEBI
 *     lines, rounded half-up — so the breakdown a user sees adds up with a
 *     pocket calculator.
 *   · The total is the sum of the lines — never a separately rounded figure.
 *
 * One simplification: the contract note rounds STT once per scrip per day
 * per side; this engine rounds per trade. Two fills of one scrip on one day
 * can therefore differ from the note by up to ₹0.50. Documented, accepted.
 *
 * Rates come from a ChargeProfile; nothing in this file knows a number.
 */

import {
  ZERO,
  add,
  bpsOf,
  cappedBpsOf,
  divCeil,
  max,
  pctOf,
  ratioBps,
  roundToRupee,
  roundToUnit,
  sub,
  times,
  type Paise,
} from '@/lib/money';
import { TICK_PAISE } from './defaults';
import type { ChargeBreakdown, ChargeRates, RoundTrip, Side, TradeLeg } from './types';

// ── Individual lines ─────────────────────────────────────────────────────

function brokerage(turnover: Paise, leg: TradeLeg, r: ChargeRates): Paise {
  return leg.product === 'MIS'
    ? cappedBpsOf(turnover, r.brokerageIntraBps, r.brokerageIntraCapPaise)
    : bpsOf(turnover, r.brokerageDelBps);
}

/** Delivery: both sides. Intraday: sell side only. Rounded to the rupee. */
function stt(turnover: Paise, leg: TradeLeg, r: ChargeRates): Paise {
  if (leg.product === 'CNC') return roundToRupee(bpsOf(turnover, r.sttDeliveryBps));
  return leg.side === 'SELL' ? roundToRupee(bpsOf(turnover, r.sttIntradaySellBps)) : ZERO;
}

/** NSE: transaction charge + IPFT, each rounded, summed. BSE: transaction charge only. */
function exchangeTxn(turnover: Paise, leg: TradeLeg, r: ChargeRates): Paise {
  if (leg.exchange === 'BSE') return bpsOf(turnover, r.exchTxnBseBps);
  return add(bpsOf(turnover, r.exchTxnNseBps), bpsOf(turnover, r.ipftNseBps));
}

function sebiFee(turnover: Paise, r: ChargeRates): Paise {
  return bpsOf(turnover, r.sebiFeeBps);
}

/** Buy side only. Rounded to the rupee — ₹0.15 of duty on a ₹5,000 buy is ₹0. */
function stampDuty(turnover: Paise, leg: TradeLeg, r: ChargeRates): Paise {
  if (leg.side !== 'BUY') return ZERO;
  return roundToRupee(bpsOf(turnover, leg.product === 'MIS' ? r.stampIntraBuyBps : r.stampDelBuyBps));
}

/** GST applies to brokerage, exchange and SEBI — never to STT or stamp duty. */
function gstOn(brokeragePaise: Paise, exchangePaise: Paise, sebiPaise: Paise, r: ChargeRates): Paise {
  return pctOf(add(brokeragePaise, exchangePaise, sebiPaise), r.gstPct);
}

/**
 * Delivery sells only; once per scrip per trading day. The engine is told
 * whether today's charge has already happened — it cannot know.
 */
function dpCharge(leg: TradeLeg, r: ChargeRates): Paise {
  if (!r.dpEnabled) return ZERO;
  if (leg.side !== 'SELL' || leg.product !== 'CNC') return ZERO;
  if (leg.dpAlreadyChargedToday) return ZERO;
  const base = r.dpChargePaise;
  return r.dpGstApplies ? add(base, pctOf(base, r.gstPct)) : base;
}

// ── Public API ───────────────────────────────────────────────────────────

function validate(leg: TradeLeg): void {
  if (!Number.isInteger(leg.quantity) || leg.quantity <= 0) {
    throw new RangeError(`quantity must be a positive integer, got ${leg.quantity}`);
  }
  if (!Number.isInteger(leg.pricePaise) || leg.pricePaise <= 0) {
    throw new RangeError(`pricePaise must be a positive integer, got ${leg.pricePaise}`);
  }
}

export function calculateCharges(leg: TradeLeg, rates: ChargeRates): ChargeBreakdown {
  validate(leg);

  const turnoverPaise = times(leg.pricePaise, leg.quantity);
  const brokeragePaise = brokerage(turnoverPaise, leg, rates);
  const sttPaise = stt(turnoverPaise, leg, rates);
  const exchangeTxnPaise = exchangeTxn(turnoverPaise, leg, rates);
  const sebiFeePaise = sebiFee(turnoverPaise, rates);
  const stampDutyPaise = stampDuty(turnoverPaise, leg, rates);
  const gstPaise = gstOn(brokeragePaise, exchangeTxnPaise, sebiFeePaise, rates);
  const dpChargePaise = dpCharge(leg, rates);

  return {
    turnoverPaise,
    brokeragePaise,
    sttPaise,
    exchangeTxnPaise,
    sebiFeePaise,
    stampDutyPaise,
    gstPaise,
    dpChargePaise,
    totalPaise: add(
      brokeragePaise,
      sttPaise,
      exchangeTxnPaise,
      sebiFeePaise,
      stampDutyPaise,
      gstPaise,
      dpChargePaise,
    ),
    profileVersion: rates.profileVersion,
  };
}

/** Entry and exit legs of one position: gross, charges both ways, net. */
export function roundTrip(entry: TradeLeg, exit: TradeLeg, rates: ChargeRates): RoundTrip {
  if (entry.side === exit.side) {
    throw new Error(`A round trip needs opposite sides; both legs are ${entry.side}`);
  }
  if (entry.quantity !== exit.quantity) {
    throw new Error(`Leg quantities differ: ${entry.quantity} vs ${exit.quantity}`);
  }

  const e = calculateCharges(entry, rates);
  const x = calculateCharges(exit, rates);

  // Long: sold for more than bought. Short: bought back for less than sold.
  const grossPnlPaise =
    entry.side === 'BUY'
      ? sub(x.turnoverPaise, e.turnoverPaise)
      : sub(e.turnoverPaise, x.turnoverPaise);
  const totalChargesPaise = add(e.totalPaise, x.totalPaise);

  return {
    entry: e,
    exit: x,
    grossPnlPaise,
    totalChargesPaise,
    netPnlPaise: sub(grossPnlPaise, totalChargesPaise),
  };
}

/**
 * The exit price at which net P&L is exactly zero — Charter §4.3 rule 5,
 * "the number that will actually change your behaviour".
 *
 * Exit charges depend on the exit price (STT, exchange, SEBI, the brokerage
 * cap), so this is a fixed point. Charges are tiny relative to price, so it
 * converges in two or three iterations. The result is rounded to the tick in
 * the direction that guarantees non-negative net P&L, then verified.
 */
export function breakEvenPrice(entry: TradeLeg, rates: ChargeRates, tickPaise: Paise = TICK_PAISE): Paise {
  validate(entry);
  if (!Number.isInteger(tickPaise) || tickPaise <= 0) {
    throw new RangeError(`tickPaise must be a positive integer, got ${tickPaise}`);
  }
  const long = entry.side === 'BUY';
  const exitSide: Side = long ? 'SELL' : 'BUY';
  const entryCharges = calculateCharges(entry, rates).totalPaise;

  let price = entry.pricePaise;
  for (let i = 0; i < 8; i++) {
    const exit: TradeLeg = { ...entry, side: exitSide, pricePaise: price, dpAlreadyChargedToday: false };
    // Per share, never under-allocated: a long must clear every paisa of charges.
    const perShare = divCeil(add(entryCharges, calculateCharges(exit, rates).totalPaise), entry.quantity);
    const next = long ? add(entry.pricePaise, perShare) : sub(entry.pricePaise, perShare);
    if (next === price) break;
    price = next;
  }

  // Onto the tick, in the safe direction, and prove it.
  let tick = roundToUnit(price, tickPaise, long ? 'up' : 'down');
  for (let i = 0; i < 4; i++) {
    const exit: TradeLeg = { ...entry, side: exitSide, pricePaise: tick, dpAlreadyChargedToday: false };
    if (roundTrip(entry, exit, rates).netPnlPaise >= 0) return tick;
    tick = long ? add(tick, tickPaise) : sub(tick, tickPaise);
  }
  return tick;
}

export interface Affordability {
  ok: boolean;
  /** Cash the order needs up front. Buys: turnover + charges. Sells: nothing. */
  requiredPaise: Paise;
  shortfallPaise: Paise;
}

/**
 * Appendix A #12 and §D.9's "exactly enough for the shares, not the charges".
 * A sell needs no cash: charges come out of the proceeds. (Margin for
 * sell-first intraday is a leverage rule, not a charge rule — week 3.)
 */
export function affordability(cashPaise: Paise, breakdown: ChargeBreakdown, side: Side): Affordability {
  const requiredPaise = side === 'BUY' ? add(breakdown.turnoverPaise, breakdown.totalPaise) : ZERO;
  const shortfall = sub(requiredPaise, cashPaise);
  return {
    ok: shortfall <= 0,
    requiredPaise,
    shortfallPaise: max(ZERO, shortfall),
  };
}

/** The trade window's "Est. slippage (5 bps)" line. Informational; not a charge. */
export function estimateSlippage(turnoverPaise: Paise, rates: ChargeRates): Paise {
  return bpsOf(turnoverPaise, rates.slippageBps);
}

/** Charges as basis points of turnover — the true cost of doing business. Display only. */
export function chargesAsBpsOfTurnover(b: ChargeBreakdown): number {
  return ratioBps(b.totalPaise, b.turnoverPaise);
}
