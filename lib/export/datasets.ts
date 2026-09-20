/**
 * The four exports (SPRINT week 4 Tuesday): trades, positions, ledger,
 * journal. Pure mappers from query rows to CSV cells, so the shape of every
 * file is tested without a database. Money is rupees to two decimals; times
 * are IST; ids are included so the files can be joined in a spreadsheet.
 */

import type { Instrument, LedgerEntry, Position } from '@/lib/db/schema';
import type { OrderRow } from '@/lib/db/queries/orders';
import { add, fromDb, neg, sub } from '@/lib/money';
import { istDay, istStamp, rupees, toCsv, type Cell } from './csv';

export const DATASETS = ['trades', 'positions', 'ledger', 'journal'] as const;
export type Dataset = (typeof DATASETS)[number];

export function isDataset(s: string): s is Dataset {
  return (DATASETS as readonly string[]).includes(s);
}

export const DATASET_INFO: Record<Dataset, { title: string; body: string }> = {
  trades: { title: 'trades.csv', body: 'One row per fill: order, instrument, fill vs reference price, turnover, every charge line as snapshotted, profile version.' },
  positions: { title: 'positions.csv', body: 'Every position, open and closed: quantities, average entry/exit, realised and net P&L, planned stop/target, R-multiple, holding period.' },
  ledger: { title: 'ledger.csv', body: 'The append-only cash ledger: deposits, withdrawals, trade debits/credits, charges, each with its running balance.' },
  journal: { title: 'journal.csv', body: 'Every order attempt with its journal: thesis, setup, conviction, feeling before and after, mistakes, lesson — rejected attempts included.' },
};

export const TRADES_HEADER = [
  'trade_id', 'order_id', 'position_id', 'executed_at_ist', 'trading_day_ist', 'symbol', 'exchange', 'isin', 'company', 'side', 'product', 'order_type', 'quantity',
  'reference_ltp', 'quote_time_ist', 'fill_price', 'turnover', 'slippage_cost', 'brokerage', 'stt', 'exchange_txn', 'sebi_fee', 'stamp_duty', 'gst', 'dp_charge', 'squareoff_penalty', 'total_charges',
  'net_cash', 'charge_profile_version', 'fill_method',
] as const;

export function tradesCsv(rows: readonly OrderRow[]): string {
  const out: Cell[][] = [];
  for (const { order, instrument, trade, charges } of rows) {
    if (!trade || !charges) continue;
    const turnover = fromDb(trade.turnoverPaise);
    const total = fromDb(charges.totalPaise);
    out.push([
      trade.id, order.id, trade.positionId, istStamp(trade.executedAt), istDay(trade.executedAt), instrument.symbol, instrument.exchange, instrument.isin, instrument.companyName,
      trade.side, trade.product, order.orderType, trade.quantity,
      rupees(trade.referenceLtpPaise === null ? null : fromDb(trade.referenceLtpPaise)), istStamp(trade.quoteTime), rupees(fromDb(trade.fillPricePaise)), rupees(turnover),
      rupees(fromDb(charges.slippageCostPaise)), rupees(fromDb(charges.brokeragePaise)), rupees(fromDb(charges.sttPaise)), rupees(fromDb(charges.exchangeTxnPaise)),
      rupees(fromDb(charges.sebiFeePaise)), rupees(fromDb(charges.stampDutyPaise)), rupees(fromDb(charges.gstPaise)), rupees(fromDb(charges.dpChargePaise)), rupees(fromDb(charges.squareoffPenaltyPaise)), rupees(total),
      rupees(trade.side === 'BUY' ? neg(add(turnover, total)) : sub(turnover, total)), charges.profileVersion, trade.fillMethod,
    ]);
  }
  return toCsv(TRADES_HEADER, out);
}

export const POSITIONS_HEADER = [
  'position_id', 'symbol', 'exchange', 'product', 'status', 'opened_at_ist', 'closed_at_ist', 'quantity_open', 'avg_entry', 'avg_exit', 'realised_gross_pnl', 'total_charges', 'net_pnl',
  'planned_sl', 'planned_target', 'risk_per_share', 'r_multiple', 'exit_reason', 'holding_period_sec', 'trade_style',
] as const;

export interface PositionExportRow {
  position: Position;
  instrument: Instrument;
}

export function positionsCsv(rows: readonly PositionExportRow[]): string {
  return toCsv(
    POSITIONS_HEADER,
    rows.map(({ position: p, instrument: i }) => [
      p.id, i.symbol, i.exchange, p.product, p.status, istStamp(p.openedAt), istStamp(p.closedAt), p.quantity,
      rupees(fromDb(p.avgEntryPaise)), rupees(p.avgExitPaise === null ? null : fromDb(p.avgExitPaise)),
      rupees(p.realisedPnlPaise === null ? null : fromDb(p.realisedPnlPaise)), rupees(fromDb(p.totalChargesPaise)), rupees(p.netPnlPaise === null ? null : fromDb(p.netPnlPaise)),
      rupees(p.plannedSlPaise === null ? null : fromDb(p.plannedSlPaise)), rupees(p.plannedTargetPaise === null ? null : fromDb(p.plannedTargetPaise)),
      rupees(p.riskPerSharePaise === null ? null : fromDb(p.riskPerSharePaise)), p.rMultiple, p.exitReason, p.holdingPeriodSec, p.tradeStyle,
    ]),
  );
}

export const LEDGER_HEADER = ['entry_id', 'at_ist', 'entry_type', 'amount', 'balance_after', 'reference_type', 'reference_id', 'description'] as const;

export function ledgerCsv(entries: readonly LedgerEntry[]): string {
  return toCsv(
    LEDGER_HEADER,
    entries.map((e) => [e.id, istStamp(e.createdAt), e.entryType, rupees(fromDb(e.amountPaise)), rupees(fromDb(e.balanceAfter)), e.referenceType, e.referenceId, e.description]),
  );
}

export const JOURNAL_HEADER = [
  'order_id', 'placed_at_ist', 'symbol', 'exchange', 'side', 'product', 'quantity', 'status', 'rejection_reason', 'planned_sl', 'planned_target',
  'thesis', 'setup', 'conviction', 'emotion_pre', 'emotion_post', 'mistakes', 'lesson', 'locked_at_ist',
] as const;

export function journalCsv(rows: readonly OrderRow[]): string {
  return toCsv(
    JOURNAL_HEADER,
    rows.map(({ order: o, instrument: i, journal: j }) => [
      o.id, istStamp(o.placedAt), i.symbol, i.exchange, o.side, o.product, o.quantity, o.status, o.rejectionReason,
      rupees(o.stoplossPaise === null ? null : fromDb(o.stoplossPaise)), rupees(o.targetPaise === null ? null : fromDb(o.targetPaise)),
      j?.thesis ?? null, j?.setupTag ?? null, j?.conviction ?? null, j?.emotionPre ?? null, j?.emotionPost ?? null, j?.mistakes?.join('|') ?? null, j?.lesson ?? null, istStamp(j?.lockedAt),
    ]),
  );
}
