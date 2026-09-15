/**
 * Charge engine types (Charter §4).
 *
 * Everything here is plain data. The engine is a pure function over these so
 * it can run identically on the client (order-window preview) and the server
 * (the authoritative `charge_breakdowns` row).
 */

import type { Paise } from '@/lib/money';

export type Side = 'BUY' | 'SELL';
export type Product = 'CNC' | 'MIS';
export type Exchange = 'NSE' | 'BSE';

/**
 * The resolved rates a calculation runs against. Mirrors `charge_profiles`
 * (Charter §9) with NUMERIC columns turned into numbers. Rates are basis
 * points unless the name says otherwise: 3 bps = 0.03 %.
 */
export interface ChargeRates {
  brokerageDelBps: number;
  brokerageIntraBps: number;
  brokerageIntraCapPaise: Paise;
  sttDeliveryBps: number;
  sttIntradaySellBps: number;
  exchTxnNseBps: number;
  exchTxnBseBps: number;
  /**
   * NSE's Investor Protection Fund Trust levy, ₹10 per crore. Charged with
   * the exchange transaction charge on NSE only; BSE has none. Zerodha rounds
   * it separately and shows the sum as one "Exchange txn charge" line.
   */
  ipftNseBps: number;
  sebiFeeBps: number;
  stampDelBuyBps: number;
  stampIntraBuyBps: number;
  /** Percent, not bps: 18 means 18 %. */
  gstPct: number;
  dpChargePaise: Paise;
  dpGstApplies: boolean;
  dpEnabled: boolean;
  slippageBps: number;
  /** Which profile version produced a breakdown — snapshotted onto the trade. */
  profileVersion: number;
}

export interface TradeLeg {
  side: Side;
  product: Product;
  exchange: Exchange;
  quantity: number;
  pricePaise: Paise;
  /**
   * DP is charged once per scrip per trading day (Charter §4.3 rule 2). The
   * engine cannot know history; the caller resolves this from the database
   * (`lib/charges/dp.ts`) and passes it in. Defaults to false.
   */
  dpAlreadyChargedToday?: boolean;
}

/**
 * One trade's charges. Each line is rounded once; STT and stamp duty to the
 * rupee (as the contract note does), everything else to the paisa.
 */
export interface ChargeBreakdown {
  turnoverPaise: Paise;
  brokeragePaise: Paise;
  sttPaise: Paise;
  /** Exchange transaction charge plus, on NSE, the IPFT levy. */
  exchangeTxnPaise: Paise;
  sebiFeePaise: Paise;
  stampDutyPaise: Paise;
  gstPaise: Paise;
  dpChargePaise: Paise;
  totalPaise: Paise;
  profileVersion: number;
}

export interface RoundTrip {
  entry: ChargeBreakdown;
  exit: ChargeBreakdown;
  grossPnlPaise: Paise;
  totalChargesPaise: Paise;
  netPnlPaise: Paise;
}
