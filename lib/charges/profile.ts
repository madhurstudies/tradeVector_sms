/**
 * Resolving a ChargeProfile row into the plain rates the engine runs on.
 *
 * This is the one file in lib/charges/ allowed to touch the database. The
 * engine itself stays pure (Charter §4.3 rule 4).
 */

import { and, desc, eq } from 'drizzle-orm';

import { db, type Db } from '@/lib/db';
import { clock } from '@/lib/time';
import { chargeProfiles, type ChargeProfile } from '@/lib/db/schema';
import { paise } from '@/lib/money';
import { ZERODHA_DEFAULTS } from './defaults';
import type { ChargeRates } from './types';

/** Postgres NUMERIC arrives as a string; the engine wants a number. */
function num(value: string | number, name: string): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) throw new Error(`charge profile ${name} is not a number: ${value}`);
  return n;
}

export function ratesFromProfile(row: ChargeProfile): ChargeRates {
  return {
    brokerageDelBps: num(row.brokerageDelBps, 'brokerage_del_bps'),
    brokerageIntraBps: num(row.brokerageIntraBps, 'brokerage_intra_bps'),
    brokerageIntraCapPaise: paise(row.brokerageIntraCapPaise),
    sttDeliveryBps: num(row.sttDeliveryBps, 'stt_delivery_bps'),
    sttIntradaySellBps: num(row.sttIntradaySellBps, 'stt_intraday_sell_bps'),
    exchTxnNseBps: num(row.exchTxnNseBps, 'exch_txn_nse_bps'),
    exchTxnBseBps: num(row.exchTxnBseBps, 'exch_txn_bse_bps'),
    ipftNseBps: num(row.ipftNseBps, 'ipft_nse_bps'),
    sebiFeeBps: num(row.sebiFeeBps, 'sebi_fee_bps'),
    stampDelBuyBps: num(row.stampDelBuyBps, 'stamp_del_buy_bps'),
    stampIntraBuyBps: num(row.stampIntraBuyBps, 'stamp_intra_buy_bps'),
    gstPct: num(row.gstPct, 'gst_pct'),
    dpChargePaise: paise(row.dpChargePaise),
    dpGstApplies: row.dpGstApplies,
    dpEnabled: row.dpEnabled,
    slippageBps: num(row.slippageBps, 'slippage_bps'),
    profileVersion: row.version,
  };
}

/**
 * The user's active profile as rates. Every user gets one at registration
 * (`createUser`), so a miss is a data problem worth failing loudly on rather
 * than papering over with defaults — except in the dev tools, where a caller
 * may prefer `ZERODHA_DEFAULTS` explicitly.
 */
export async function getActiveRates(userId: string): Promise<ChargeRates> {
  const [row] = await db
    .select()
    .from(chargeProfiles)
    .where(and(eq(chargeProfiles.userId, userId), eq(chargeProfiles.isActive, true)))
    .orderBy(desc(chargeProfiles.version))
    .limit(1);

  if (!row) throw new Error(`No active charge profile for user ${userId}`);
  return ratesFromProfile(row);
}

/** The active profile row itself — for the editor's name and version. */
export async function getActiveProfile(userId: string): Promise<ChargeProfile> {
  const [row] = await db
    .select()
    .from(chargeProfiles)
    .where(and(eq(chargeProfiles.userId, userId), eq(chargeProfiles.isActive, true)))
    .orderBy(desc(chargeProfiles.version))
    .limit(1);
  if (!row) throw new Error(`No active charge profile for user ${userId}`);
  return row;
}

/**
 * Save an edit as a NEW version (Charter §4.3): the previous row is kept and
 * deactivated, never changed, because every trade snapshots the version it
 * used and a history that rewrites its rates rewrites its P&L.
 */
export async function createProfileVersion(userId: string, rates: Omit<ChargeRates, 'profileVersion'>, name: string, conn: Db = db): Promise<ChargeProfile> {
  return conn.transaction(async (tx) => {
    const [latest] = await tx
      .select({ version: chargeProfiles.version })
      .from(chargeProfiles)
      .where(eq(chargeProfiles.userId, userId))
      .orderBy(desc(chargeProfiles.version))
      .limit(1)
      .for('update');
    const version = (latest?.version ?? 0) + 1;

    await tx.update(chargeProfiles).set({ isActive: false }).where(and(eq(chargeProfiles.userId, userId), eq(chargeProfiles.isActive, true)));

    const [row] = await tx
      .insert(chargeProfiles)
      .values({
        userId,
        version,
        isActive: true,
        name,
        brokerageDelBps: String(rates.brokerageDelBps),
        brokerageIntraBps: String(rates.brokerageIntraBps),
        brokerageIntraCapPaise: rates.brokerageIntraCapPaise,
        sttDeliveryBps: String(rates.sttDeliveryBps),
        sttIntradaySellBps: String(rates.sttIntradaySellBps),
        exchTxnNseBps: String(rates.exchTxnNseBps),
        exchTxnBseBps: String(rates.exchTxnBseBps),
        ipftNseBps: String(rates.ipftNseBps),
        sebiFeeBps: String(rates.sebiFeeBps),
        stampDelBuyBps: String(rates.stampDelBuyBps),
        stampIntraBuyBps: String(rates.stampIntraBuyBps),
        gstPct: String(rates.gstPct),
        dpChargePaise: rates.dpChargePaise,
        dpGstApplies: rates.dpGstApplies,
        dpEnabled: rates.dpEnabled,
        slippageBps: String(rates.slippageBps),
        createdAt: clock.now(),
      })
      .returning();
    if (!row) throw new Error('Charge profile insert returned no row');
    return row;
  });
}

export { ZERODHA_DEFAULTS };
