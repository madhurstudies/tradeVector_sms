/**
 * Zerodha's published equity structure as of 2026 (Charter §4.1, skill
 * `indian-charges`). These are the DEFAULTS — the same numbers the
 * `charge_profiles` columns default to — and every one is user-overridable.
 * Never hardcode a rate anywhere else.
 */

import { paise } from '@/lib/money';
import type { ChargeRates } from './types';

export const ZERODHA_DEFAULTS: ChargeRates = {
  brokerageDelBps: 0,
  brokerageIntraBps: 3, // 0.03 %
  brokerageIntraCapPaise: paise(2000), // ₹20
  sttDeliveryBps: 10, // 0.1 %, both sides
  sttIntradaySellBps: 2.5, // 0.025 %, sell only
  exchTxnNseBps: 0.297, // 0.00297 %
  exchTxnBseBps: 0.375, // 0.00375 %
  sebiFeeBps: 0.01, // ₹10 per crore
  stampDelBuyBps: 1.5, // 0.015 %, buy only
  stampIntraBuyBps: 0.3, // 0.003 %, buy only
  gstPct: 18,
  dpChargePaise: paise(1300), // ₹13, + GST → ₹15.34
  dpGstApplies: true,
  dpEnabled: true,
  slippageBps: 5,
  profileVersion: 1,
};

/** Tick size for NSE/BSE equity: ₹0.05. */
export const TICK_PAISE = 5;
