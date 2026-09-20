/**
 * Market-order placement — the one write path for trades (Charter §5, SPRINT
 * week 3 Thursday).
 *
 * One transaction: lock the cash balance → order → position → trade →
 * charge snapshot → ledger rows. Either every row lands or none does; there
 * is no state in which funds left the ledger and no position exists.
 *
 * What gets a REJECTED row and what does not: an order the market would have
 * taken but the account cannot (short of cash, nothing to sell) is recorded
 * with its reason and its journal — that attempt is behavioural data. A form
 * that never amounted to an order (bad quantity, closed market, dead quote,
 * MIS on a trade-for-trade scrip) is answered without touching the database.
 *
 * v0.1 rules, recorded in docs/DECISIONS.md:
 *  - Market orders only. Outside 09:15–15:30 IST the trade window queues the
 *    order instead (`queue-order.ts`); the fill job then calls this function
 *    with `queued` set, and the same transaction resolves the queue row.
 *  - A SELL closes an open position of the same product; sell-first intraday
 *    arrives with leverage (decision 23), because it is the same margin rule.
 *  - MIS is 1× in v0.1: a buy needs turnover plus charges in cash, like CNC.
 */

import { and, eq, inArray } from 'drizzle-orm';

import { hasDpBeenChargedToday } from '@/lib/charges/dp';
import type { ChargeRates, Exchange, Product } from '@/lib/charges/types';
import { db, type Db, type Tx } from '@/lib/db';
import { lockUserCash, readBalance } from '@/lib/db/queries/funds';
import { getOpenPosition } from '@/lib/db/queries/positions';
import { chargeBreakdowns, journalEntries, ledgerEntries, orders, positions, queuedOrders, trades, type Instrument } from '@/lib/db/schema';
import { tradeability } from '@/lib/market/instrument-master';
import type { MarketClock } from '@/lib/market/market-clock';
import { quoteAgeSeconds, type Quote } from '@/lib/market/provider';
import { ZERO, abs, add, divRound, formatPaise, fromDb, neg, ratioBps, sub, times, type Paise } from '@/lib/money';
import { istDateKey, istParts } from '@/lib/time/ist';
import type { OrderInput } from './order-input';
import { checkPlan } from './order-input';
import { buildOrderPreview, type OrderPreview } from './preview';
import { SQUAREOFF_MINUTE_OF_DAY } from './triggers';

/** A quote older than this during the session is a failed refresh, not a price. */
export const MAX_QUOTE_AGE_SEC = 30 * 60;

export interface PlaceOrderRequest {
  userId: string;
  instrument: Instrument;
  input: OrderInput;
  quote: Quote;
  rates: ChargeRates;
  marketClock: MarketClock;
  /** Seed script only: every row it writes is flagged so `wipeSeedData` and the health check can find it. */
  isSeedData?: boolean;
  /**
   * Set by the fill job for an order queued outside market hours. `quote` is
   * then the session's opening price stamped 09:15, the order is dated from
   * when it was queued, and the queue row is resolved in the same transaction
   * — or the whole fill rolls back if the row was cancelled meanwhile.
   */
  queued?: { id: number; queuedAt: Date };
  /**
   * Set by the automation (`automation.ts`) for a fill decided on bars —
   * a resting limit, the plan's stop or target, or the 15:20 square-off.
   * `quote` is then the reference price the bar gave; market-hours and
   * staleness checks are skipped (the bar already happened); exact fills
   * pay no slippage; the exit reason is recorded; a square-off adds the
   * broker's penalty to the charges.
   */
  execution?: AutomatedExecution;
}

export interface AutomatedExecution {
  kind: 'LIMIT' | 'SL_HIT' | 'TP_HIT' | 'AUTO_SQUAREOFF';
  /** The bar it happened in; its start becomes the trade's quote time. */
  barStart: Date;
  /** Limit and target fills are exact; the stop and the square-off are market fills with slippage. */
  exact: boolean;
  /** The limit or the trigger price, for the order row. */
  pricePaise?: Paise;
  /** ₹50 + GST when the broker squared you off (Charter §4.4). */
  penaltyPaise?: Paise;
  /** A marketable limit filled against the live quote: the usual market-hours and staleness checks still apply. */
  live?: boolean;
}

export interface PlaceOrderDeps {
  conn?: Db;
  /** Test seam: runs inside the transaction after every row but the ledger. */
  beforeLedger?: () => Promise<void>;
}

export type PlaceOrderResult =
  | {
      status: 'FILLED';
      orderId: number;
      tradeId: number;
      positionId: number;
      positionStatus: 'OPEN' | 'CLOSED';
      preview: OrderPreview;
      balanceAfterPaise: Paise;
      /** Set when this fill closed the position. */
      realisedNetPnlPaise: Paise | null;
      /** Every charge on the fill, the square-off penalty included. */
      chargesPaise: Paise;
    }
  | {
      status: 'REJECTED';
      /** Null when the attempt never became an order. */
      orderId: number | null;
      reason: string;
      /** Which form field to attach the reason to, if any. */
      field?: string;
    };

export async function placeMarketOrder(req: PlaceOrderRequest, deps: PlaceOrderDeps = {}): Promise<PlaceOrderResult> {
  const conn = deps.conn ?? db;
  const { input, instrument, quote, marketClock } = req;
  const execution = req.execution ?? null;
  // An exact fill (a limit, a target) is the price itself: no slippage in the preview.
  const rates: ChargeRates = execution?.exact ? { ...req.rates, slippageBps: 0 } : req.rates;
  const isSeedData = req.isSeedData ?? false;
  const now = marketClock.now();
  const exchange = instrument.exchange as Exchange;
  const product: Product = input.product;
  const penaltyPaise = execution?.penaltyPaise ?? ZERO;

  // ── Refusals that never become an order ─────────────────────────────────
  if (!instrument.isActive) return reject('That scrip is no longer listed');
  const t = tradeability(exchange, instrument.series ?? '');
  if (!t.cnc) return reject(t.reason ?? 'Not tradeable');
  if (product === 'MIS' && !t.mis) return reject(t.reason ?? 'MIS is not permitted on this scrip', 'product');
  // A bar-decided fill already happened; the evaluation may run after the close.
  if ((!execution || execution.live) && !marketClock.acceptsOrders(now)) {
    return reject('Market is closed — orders are accepted 09:15–15:30 IST on trading days');
  }
  // The broker squares off from 15:20 and takes no new intraday position after it — nor would one have a 15:20 price to close at.
  if (product === 'MIS' && input.side === 'BUY' && !req.queued && (!execution || execution.live) && istParts(now).minutesOfDay >= SQUAREOFF_MINUTE_OF_DAY) {
    return reject('MIS positions cannot be opened from 15:20 — the broker is squaring off; use CNC', 'product');
  }
  if (!Number.isInteger(quote.ltpPaise) || quote.ltpPaise <= 0) {
    return reject(`No usable price for ${instrument.symbol}; refusing to fill`);
  }
  // A queued fill uses the day's open and a bar-decided fill its bar, however late the job runs.
  if (!req.queued && (!execution || execution.live) && quoteAgeSeconds(quote, now) > MAX_QUOTE_AGE_SEC) {
    return reject('The last price is over 30 minutes old; refusing to fill on a stale quote');
  }
  // The plan was checked against the price the trader saw. A queued order's
  // open can gap through its stop or target overnight; that is a fact about
  // the trade, not a reason to refuse it.
  const planErrors = req.queued || execution ? {} : checkPlan(input.side, quote.ltpPaise, input.plannedSl, input.plannedTarget);
  const firstPlanError = Object.entries(planErrors)[0];
  if (firstPlanError) return reject(firstPlanError[1], firstPlanError[0]);

  const tradingDay = marketClock.tradingDayIST();
  const dpAlreadyChargedToday =
    input.side === 'SELL' ? await hasDpBeenChargedToday({ userId: req.userId, instrumentId: instrument.id, tradingDayIST: tradingDay }) : false;

  return conn.transaction(async (tx) => {
    // Every cash movement for this user waits here, and reads a fresh balance after.
    await lockUserCash(tx, req.userId);
    const cash = await readBalance(tx, req.userId);

    const preview = buildOrderPreview({
      side: input.side,
      product,
      exchange,
      quantity: input.quantity,
      ltpPaise: quote.ltpPaise,
      rates,
      cashPaise: cash,
      dpAlreadyChargedToday,
    });

    const open = await getOpenPosition(req.userId, instrument.id, product, tx);

    // ── Refusals the market would not have made, recorded as REJECTED ────
    if (input.side === 'BUY' && !preview.affordability.ok) {
      const reason = `Insufficient funds: ${formatPaise(preview.turnoverPaise)} for the shares plus ${formatPaise(preview.charges.totalPaise)} in charges needs ${formatPaise(preview.affordability.requiredPaise)}; available ${formatPaise(cash)}`;
      const orderId = await insertRejected(tx, req, now, reason);
      return { status: 'REJECTED', orderId, reason, field: 'quantity' };
    }
    if (input.side === 'SELL' && (!open || open.quantity < input.quantity)) {
      // An automated exit finding nothing to exit was beaten to it by another run (the job and a page's check both saw the bar): no row.
      // A trader's own queued order short of shares is an account-caused refusal and is recorded like any other.
      if (execution && !execution.live && !req.queued) return { status: 'REJECTED', orderId: null, reason: 'Position already closed' };
      const held = open?.quantity ?? 0;
      const reason =
        held === 0
          ? `Nothing to sell: no open ${product} position in ${instrument.symbol}`
          : `You hold ${held} ${instrument.symbol} (${product}); cannot sell ${input.quantity}`;
      const orderId = await insertRejected(tx, req, now, reason);
      return { status: 'REJECTED', orderId, reason, field: 'quantity' };
    }
    // An automated exit sells the whole position as it was judged; one that changed meanwhile (a split applied, a partial sell) is judged again next run, never sold in part.
    if (input.side === 'SELL' && execution && !execution.live && !req.queued && open!.quantity !== input.quantity) {
      return { status: 'REJECTED', orderId: null, reason: 'Position changed since it was judged' };
    }

    // ── The fill ─────────────────────────────────────────────────────────
    const [order] = await tx
      .insert(orders)
      .values({
        userId: req.userId,
        instrumentId: instrument.id,
        side: input.side,
        product,
        orderType: orderTypeOf(execution),
        limitPricePaise: execution && (execution.kind === 'LIMIT' || execution.kind === 'TP_HIT') ? (execution.pricePaise ?? null) : null,
        triggerPricePaise: execution?.kind === 'SL_HIT' ? (execution.pricePaise ?? null) : null,
        quantity: input.quantity,
        stoplossPaise: input.plannedSl,
        targetPaise: input.plannedTarget,
        status: 'FILLED',
        placedAt: req.queued?.queuedAt ?? now,
        resolvedAt: now,
        isSeedData,
      })
      .returning({ id: orders.id });
    if (!order) throw new Error('Order insert returned no row');

    await tx.insert(journalEntries).values(journalRow(order.id, req, req.queued?.queuedAt ?? now));
    if (req.queued) await resolveQueued(tx, req.queued.id, 'FILLED', order.id, now, null);

    const fill = preview.fill.fillPaise;
    const charges = preview.charges;
    // Where a stop/target walk starts: after the bar the entry sat in — a bar-decided fill's bar; the instant before the open for a
    // queued fill (the fill IS the open, the whole opening bar comes after it); now for a live fill.
    const cursor = execution && !execution.live ? execution.barStart : req.queued ? new Date(quote.quoteTime.getTime() - 1) : now;
    // Every charge the fill carries — the engine's lines plus, on a square-off, the broker's penalty.
    const chargesTotal = add(charges.totalPaise, penaltyPaise);
    let positionId: number;
    let positionStatus: 'OPEN' | 'CLOSED' = 'OPEN';
    let realisedNetPnlPaise: Paise | null = null;

    if (input.side === 'BUY') {
      if (open) {
        const hadPlan = open.plannedSlPaise !== null || open.plannedTargetPaise !== null;
        const newQty = open.quantity + input.quantity;
        const cost = add(times(fromDb(open.avgEntryPaise), open.quantity), preview.turnoverPaise);
        await tx
          .update(positions)
          .set({
            quantity: newQty,
            avgEntryPaise: divRound(cost, newQty),
            totalChargesPaise: add(fromDb(open.totalChargesPaise), chargesTotal),
            // A position with a plan keeps it whole — a field the add-on brings would be judged on bars from before it existed;
            // change a plan from Positions, which judges the old one first. A plan-less position takes the add-on's plan, dated from the add-on.
            ...(hadPlan ? {} : { plannedSlPaise: input.plannedSl, plannedTargetPaise: input.plannedTarget, riskPerSharePaise: riskPerShare(fill, input.plannedSl), stopsCheckedAt: cursor }),
          })
          .where(eq(positions.id, open.id));
        positionId = open.id;
      } else {
        const [pos] = await tx
          .insert(positions)
          .values({
            userId: req.userId,
            instrumentId: instrument.id,
            product,
            status: 'OPEN',
            quantity: input.quantity,
            avgEntryPaise: fill,
            totalChargesPaise: chargesTotal,
            plannedSlPaise: input.plannedSl,
            plannedTargetPaise: input.plannedTarget,
            riskPerSharePaise: riskPerShare(fill, input.plannedSl),
            openedAt: now,
            stopsCheckedAt: cursor,
            isSeedData,
          })
          .returning({ id: positions.id });
        if (!pos) throw new Error('Position insert returned no row');
        positionId = pos.id;
      }
    } else {
      // Guarded above: `open` exists and covers the quantity.
      //
      // Realised P&L comes from the position's own trades, not from the
      // rounded average: the cost of everything sold so far is what was paid
      // minus what the shares still held carry at the average — so a full
      // close reconciles with the ledger to the paisa (closing cash minus
      // opening cash IS the net P&L), and a split in between (the average
      // and the remaining quantity both rescaled, Charter §6) changes nothing.
      const pos = open!;
      const remaining = pos.quantity - input.quantity;
      const legs = await positionLegs(tx, pos.id);
      const soldTotal = legs.soldQty + input.quantity;
      const exitProceeds = add(legs.soldTurnover, preview.turnoverPaise);
      const allocatedCost = sub(legs.boughtTurnover, times(fromDb(pos.avgEntryPaise), remaining));
      const realisedGross = sub(exitProceeds, allocatedCost);
      const totalCharges = add(fromDb(pos.totalChargesPaise), chargesTotal);
      const netPnl = sub(realisedGross, totalCharges);
      const closed = remaining === 0;
      const risk = fromDb(pos.riskPerSharePaise);
      const rMultiple = closed && pos.riskPerSharePaise !== null && risk > 0 ? rMultipleOf(netPnl, risk, soldTotal) : null;

      await tx
        .update(positions)
        .set({
          quantity: remaining,
          avgExitPaise: divRound(exitProceeds, soldTotal),
          realisedPnlPaise: realisedGross,
          totalChargesPaise: totalCharges,
          netPnlPaise: netPnl,
          ...(closed
            ? {
                status: 'CLOSED',
                exitReason: exitReasonOf(execution),
                closedAt: now,
                holdingPeriodSec: Math.floor((now.getTime() - pos.openedAt.getTime()) / 1000),
                tradeStyle: tradeStyle(pos.openedAt, now),
                rMultiple: rMultiple === null ? null : rMultiple.toFixed(4),
              }
            : {}),
        })
        .where(eq(positions.id, pos.id));
      positionId = pos.id;
      if (closed) {
        positionStatus = 'CLOSED';
        realisedNetPnlPaise = netPnl;
        // Charter §9: the entry's journal gets its "after" half when the trade is over.
        if (legs.buyOrderIds.length > 0) {
          await tx
            .update(journalEntries)
            .set({
              emotionPost: input.emotionPre,
              ...(input.mistakes.length > 0 ? { mistakes: input.mistakes } : {}),
              ...(input.lesson ? { lesson: input.lesson } : {}),
            })
            .where(inArray(journalEntries.orderId, legs.buyOrderIds));
        }
      }
    }

    const [trade] = await tx
      .insert(trades)
      .values({
        orderId: order.id,
        userId: req.userId,
        instrumentId: instrument.id,
        positionId,
        side: input.side,
        product,
        quantity: input.quantity,
        fillPricePaise: fill,
        referenceLtpPaise: quote.ltpPaise,
        quoteTime: execution && !execution.live ? execution.barStart : quote.quoteTime,
        turnoverPaise: preview.turnoverPaise,
        executedAt: now,
        fillMethod: execution && !execution.live ? 'candle_reconstruct' : req.queued ? 'amo_open' : 'live_ltp',
        isSeedData,
      })
      .returning({ id: trades.id });
    if (!trade) throw new Error('Trade insert returned no row');

    await tx.insert(chargeBreakdowns).values({
      tradeId: trade.id,
      brokeragePaise: charges.brokeragePaise,
      sttPaise: charges.sttPaise,
      exchangeTxnPaise: charges.exchangeTxnPaise,
      sebiFeePaise: charges.sebiFeePaise,
      stampDutyPaise: charges.stampDutyPaise,
      gstPaise: charges.gstPaise,
      dpChargePaise: charges.dpChargePaise,
      slippageCostPaise: preview.slippageCostPaise,
      squareoffPenaltyPaise: penaltyPaise,
      totalPaise: chargesTotal,
      profileVersion: charges.profileVersion,
      computedAt: now,
    });

    if (deps.beforeLedger) await deps.beforeLedger();

    // ── Ledger: the shares, then the charges, each with its running balance ──
    const label = `${input.side} ${input.quantity} ${instrument.symbol} @ ${formatPaise(fill)} (${product}${labelSuffix(req)})`;
    const sharesDelta = input.side === 'BUY' ? neg(preview.turnoverPaise) : preview.turnoverPaise;
    const afterShares = add(cash, sharesDelta);
    const afterCharges = sub(afterShares, chargesTotal);
    await tx.insert(ledgerEntries).values([
      {
        userId: req.userId,
        entryType: input.side === 'BUY' ? 'TRADE_DEBIT' : 'TRADE_CREDIT',
        amountPaise: sharesDelta,
        balanceAfter: afterShares,
        referenceType: 'trade',
        referenceId: trade.id,
        description: label,
        createdAt: now,
        isSeedData,
      },
      {
        userId: req.userId,
        entryType: 'CHARGE',
        amountPaise: neg(chargesTotal),
        balanceAfter: afterCharges,
        referenceType: 'trade',
        referenceId: trade.id,
        description: penaltyPaise > 0 ? `Charges on ${label}, incl. ₹${formatPaise(penaltyPaise).slice(1)} square-off penalty` : `Charges on ${label}`,
        createdAt: now,
        isSeedData,
      },
    ]);

    return {
      status: 'FILLED',
      orderId: order.id,
      tradeId: trade.id,
      positionId,
      positionStatus,
      preview,
      balanceAfterPaise: afterCharges,
      realisedNetPnlPaise,
      chargesPaise: chargesTotal,
    };
  });
}

function orderTypeOf(execution: AutomatedExecution | null): string {
  switch (execution?.kind) {
    case 'LIMIT':
    case 'TP_HIT':
      return 'LIMIT';
    case 'SL_HIT':
      return 'SL_M';
    default:
      return 'MARKET';
  }
}

function exitReasonOf(execution: AutomatedExecution | null): string {
  switch (execution?.kind) {
    case 'SL_HIT':
    case 'TP_HIT':
    case 'AUTO_SQUAREOFF':
      return execution.kind;
    default:
      return 'MANUAL';
  }
}

function labelSuffix(req: PlaceOrderRequest): string {
  switch (req.execution?.kind) {
    case 'LIMIT':
      return ', limit';
    case 'SL_HIT':
      return ', stop loss hit';
    case 'TP_HIT':
      return ', target hit';
    case 'AUTO_SQUAREOFF':
      return ', auto square-off';
    default:
      return req.queued ? ', queued, filled at the open' : '';
  }
}

function reject(reason: string, field?: string): PlaceOrderResult {
  return { status: 'REJECTED', orderId: null, reason, field };
}

export async function insertRejected(tx: Tx, req: PlaceOrderRequest, now: Date, reason: string): Promise<number> {
  const [order] = await tx
    .insert(orders)
    .values({
      userId: req.userId,
      instrumentId: req.instrument.id,
      side: req.input.side,
      product: req.input.product,
      orderType: orderTypeOf(req.execution ?? null),
      limitPricePaise: req.execution?.kind === 'LIMIT' ? (req.execution.pricePaise ?? null) : null,
      quantity: req.input.quantity,
      stoplossPaise: req.input.plannedSl,
      targetPaise: req.input.plannedTarget,
      status: 'REJECTED',
      rejectionReason: reason,
      placedAt: req.queued?.queuedAt ?? now,
      resolvedAt: now,
      isSeedData: req.isSeedData ?? false,
    })
    .returning({ id: orders.id });
  if (!order) throw new Error('Order insert returned no row');
  await tx.insert(journalEntries).values(journalRow(order.id, req, req.queued?.queuedAt ?? now));
  if (req.queued) await resolveQueued(tx, req.queued.id, 'REJECTED', order.id, now, reason);
  return order.id;
}

/** Thrown when a queued order was cancelled between the job reading it and filling it; rolls the fill back. */
export class QueuedOrderGoneError extends Error {
  constructor(id: number) {
    super(`Queued order ${id} is no longer queued`);
    this.name = 'QueuedOrderGoneError';
  }
}

/** The queue row's one transition, inside the fill's transaction. Guarded on status so a cancel that raced us wins. */
async function resolveQueued(tx: Tx, id: number, status: 'FILLED' | 'REJECTED', orderId: number, now: Date, resolution: string | null): Promise<void> {
  const done = await tx
    .update(queuedOrders)
    .set({ status, orderId, resolvedAt: now, resolution })
    .where(and(eq(queuedOrders.id, id), eq(queuedOrders.status, 'QUEUED')))
    .returning({ id: queuedOrders.id });
  if (done.length !== 1) throw new QueuedOrderGoneError(id);
}

function journalRow(orderId: number, req: PlaceOrderRequest, now: Date) {
  return {
    orderId,
    userId: req.userId,
    thesis: req.input.thesis,
    setupTag: req.input.setupTag,
    conviction: req.input.conviction,
    emotionPre: req.input.emotionPre,
    mistakes: req.input.mistakes.length > 0 ? req.input.mistakes : null,
    lesson: req.input.lesson,
    lockedAt: now,
    createdAt: now,
    isSeedData: req.isSeedData ?? false,
  };
}

function riskPerShare(entry: Paise, sl: Paise | null): Paise | null {
  return sl === null ? null : abs(sub(entry, sl));
}

/** Net P&L over the rupees put at risk (risk per share × shares exited). Display-grade ratio. */
function rMultipleOf(netPnl: Paise, riskPerSharePaise: Paise, quantity: number): number {
  return ratioBps(netPnl, times(riskPerSharePaise, quantity)) / 10_000;
}

function tradeStyle(openedAt: Date, closedAt: Date): 'INTRADAY' | 'SWING' | 'POSITIONAL' {
  if (istDateKey(openedAt) === istDateKey(closedAt)) return 'INTRADAY';
  const days = (closedAt.getTime() - openedAt.getTime()) / 86_400_000;
  return days <= 10 ? 'SWING' : 'POSITIONAL';
}

/** The position's trades summed as executed — after a split the quantities are in old shares, the money is not. */
interface PositionLegs {
  boughtTurnover: Paise;
  soldQty: number;
  soldTurnover: Paise;
  buyOrderIds: number[];
}

export async function positionLegs(tx: Tx, positionId: number): Promise<PositionLegs> {
  const rows = await tx
    .select({ quantity: trades.quantity, side: trades.side, turnoverPaise: trades.turnoverPaise, orderId: trades.orderId })
    .from(trades)
    .where(eq(trades.positionId, positionId));
  const out: PositionLegs = { boughtTurnover: ZERO, soldQty: 0, soldTurnover: ZERO, buyOrderIds: [] };
  for (const r of rows) {
    if (r.side === 'BUY') {
      out.boughtTurnover = add(out.boughtTurnover, fromDb(r.turnoverPaise));
      out.buyOrderIds.push(r.orderId);
    } else {
      out.soldQty += r.quantity;
      out.soldTurnover = add(out.soldTurnover, fromDb(r.turnoverPaise));
    }
  }
  return out;
}
