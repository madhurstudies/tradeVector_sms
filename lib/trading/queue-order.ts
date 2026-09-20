/**
 * Orders placed outside market hours (Charter §5.1: PENDING → QUEUED → OPEN).
 *
 * The trade window queues instead of refusing when the market is shut. A
 * queued order is a request, not a trade: nothing moves in the ledger until
 * the fill job runs after the next open and hands it to `placeMarketOrder`
 * with the session's opening price — the same thing a broker's after-market
 * market order gets. The job resolves each request in the fill's own
 * transaction, so a request is filled once or not at all.
 *
 * What is checked when, and why:
 *  - At queue time: the scrip, the product, the plan against the last price,
 *    and whether the account can plausibly afford it at that price — with
 *    every other queued request counted, so ten orders cannot each claim the
 *    same cash. Refusals the account causes are recorded as REJECTED orders
 *    with their journal, exactly like a live order (they are behavioural data).
 *  - At fill time: everything again, at the real opening price, by
 *    `placeMarketOrder`. An overnight gap that makes the order unaffordable
 *    becomes a REJECTED order at the open, with the reason.
 *  - A request is valid for one session only. If the job could not fill it
 *    on its day (no price came through), the next run expires it; the
 *    trader queues again rather than being filled on a day they did not
 *    choose.
 */

import { and, asc, eq, lt } from 'drizzle-orm';

import { refreshAnalytics } from '@/lib/analytics/cache';

import type { ChargeRates, Exchange, Product, Side } from '@/lib/charges/types';
import { db, type Db, type DbOrTx } from '@/lib/db';
import { lockUserCash, readBalance } from '@/lib/db/queries/funds';
import { getOpenPosition } from '@/lib/db/queries/positions';
import { instruments, queuedOrders, type Instrument, type QueuedOrder } from '@/lib/db/schema';
import { tradeability } from '@/lib/market/instrument-master';
import { SESSION_BOUNDARIES, type MarketClock } from '@/lib/market/market-clock';
import type { Quote } from '@/lib/market/provider';
import { ZERO, add, formatPaise, fromDb, max, min, sub, type Paise } from '@/lib/money';
import { formatIST, istDateKey, istParts } from '@/lib/time/ist';
import { fillPrice } from './fill';
import { checkLimit, checkPlan, type OrderInput } from './order-input';
import { syncCorporateActions, type IngestedAction } from './corporate-actions';
import { insertRejected, placeMarketOrder, type PlaceOrderRequest, type PlaceOrderResult } from './place-order';
import { buildOrderPreview, type OrderPreview } from './preview';
import { isMarketable } from './triggers';

export interface QueueOrderRequest {
  userId: string;
  instrument: Instrument;
  input: OrderInput;
  /** The last price the trader is looking at — the estimate is built on it. May be days old on a weekend. */
  quote: Quote;
  rates: ChargeRates;
  marketClock: MarketClock;
  isSeedData?: boolean;
}

export type QueueOrderResult =
  | { status: 'QUEUED'; queuedId: number; executeAt: Date; estimate: OrderPreview }
  /** A limit that was already marketable during the session: filled at once, like a broker would. */
  | { status: 'FILLED'; result: Extract<PlaceOrderResult, { status: 'FILLED' }> }
  | { status: 'REJECTED'; orderId: number | null; reason: string; field?: string };

export async function queueOrder(req: QueueOrderRequest, conn: Db = db): Promise<QueueOrderResult> {
  const { input, instrument, quote, rates, marketClock } = req;
  const now = marketClock.now();
  const exchange = instrument.exchange as Exchange;
  const product: Product = input.product;

  const limit = input.orderType === 'LIMIT';
  if (!limit && marketClock.acceptsOrders(now)) return reject('The market is open — place the order instead of queueing it');
  const limitError = checkLimit(input.orderType, input.limitPrice);
  if (limitError) return reject(limitError, 'limitPrice');
  if (!instrument.isActive) return reject('That scrip is no longer listed');
  const t = tradeability(exchange, instrument.series ?? '');
  if (!t.cnc) return reject(t.reason ?? 'Not tradeable');
  if (product === 'MIS' && !t.mis) return reject(t.reason ?? 'MIS is not permitted on this scrip', 'product');
  if (!Number.isInteger(quote.ltpPaise) || quote.ltpPaise <= 0) {
    return reject(`No last price for ${instrument.symbol}; cannot estimate the order`);
  }
  // The plan is checked against the price the order would fill at: the limit, or the last price.
  const referencePaise = limit ? input.limitPrice! : quote.ltpPaise;
  const planErrors = checkPlan(input.side, referencePaise, input.plannedSl, input.plannedTarget);
  const firstPlanError = Object.entries(planErrors)[0];
  if (firstPlanError) return reject(firstPlanError[1], firstPlanError[0]);

  // A limit already past the price during the session fills now, at the better of the limit and the market fill.
  if (limit && marketClock.acceptsOrders(now) && isMarketable(input.side, input.limitPrice!, quote.ltpPaise)) {
    const market = fillPrice(quote.ltpPaise, input.side, rates.slippageBps).fillPaise;
    const at = input.side === 'BUY' ? min(input.limitPrice!, market) : max(input.limitPrice!, market);
    const result = await placeMarketOrder(
      { ...req, quote: { ...quote, ltpPaise: at }, execution: { kind: 'LIMIT', barStart: quote.quoteTime, exact: true, pricePaise: input.limitPrice!, live: true } },
      { conn },
    );
    if (result.status === 'FILLED') return { status: 'FILLED', result };
    return result;
  }

  // A limit placed during the session rests in this session; anything else waits for the next open.
  const executeAt = limit && marketClock.acceptsOrders(now) ? now : marketClock.nextOpen(now);

  return conn.transaction(async (tx) => {
    await lockUserCash(tx, req.userId);
    const cash = await readBalance(tx, req.userId);
    const estimate = buildOrderPreview({
      side: input.side,
      product,
      exchange,
      quantity: input.quantity,
      ltpPaise: referencePaise,
      rates: limit ? { ...rates, slippageBps: 0 } : rates, // a limit fills at its price, no slippage
      cashPaise: cash,
      dpAlreadyChargedToday: false,
    });
    const pending = await pendingCommitments(tx, req.userId, instrument.id, product);
    const placeReq: PlaceOrderRequest = { ...req, quote, rates, marketClock };

    if (input.side === 'BUY') {
      const free = sub(cash, pending.reservedPaise);
      if (estimate.affordability.requiredPaise > free) {
        const reason =
          pending.reservedPaise > 0
            ? `Insufficient funds: this needs about ${formatPaise(estimate.affordability.requiredPaise)}; available ${formatPaise(cash)}, of which ${formatPaise(pending.reservedPaise)} is already committed to ${pending.buyCount} queued order${pending.buyCount === 1 ? '' : 's'}`
            : `Insufficient funds: this needs about ${formatPaise(estimate.affordability.requiredPaise)}; available ${formatPaise(cash)}`;
        const orderId = await insertRejected(tx, placeReq, now, reason);
        return { status: 'REJECTED', orderId, reason, field: 'quantity' };
      }
    } else {
      const open = await getOpenPosition(req.userId, instrument.id, product, tx);
      const held = open?.quantity ?? 0;
      const free = held - pending.sellQuantity;
      if (input.quantity > free) {
        const reason =
          held === 0
            ? `Nothing to sell: no open ${product} position in ${instrument.symbol}`
            : pending.sellQuantity > 0
              ? `You hold ${held} ${instrument.symbol} (${product}) and ${pending.sellQuantity} are already queued to sell; cannot queue ${input.quantity} more`
              : `You hold ${held} ${instrument.symbol} (${product}); cannot sell ${input.quantity}`;
        const orderId = await insertRejected(tx, placeReq, now, reason);
        return { status: 'REJECTED', orderId, reason, field: 'quantity' };
      }
    }

    const [row] = await tx
      .insert(queuedOrders)
      .values({
        userId: req.userId,
        instrumentId: instrument.id,
        side: input.side,
        product,
        orderType: input.orderType,
        limitPricePaise: input.limitPrice,
        quantity: input.quantity,
        stoplossPaise: input.plannedSl,
        targetPaise: input.plannedTarget,
        thesis: input.thesis,
        setupTag: input.setupTag,
        conviction: input.conviction,
        emotionPre: input.emotionPre,
        mistakes: input.mistakes.length > 0 ? input.mistakes : null,
        lesson: input.lesson,
        referenceLtpPaise: quote.ltpPaise,
        quoteTime: quote.quoteTime,
        estimatedNetPaise: estimate.netPaise,
        queuedAt: now,
        executeAt,
        status: 'QUEUED',
        isSeedData: req.isSeedData ?? false,
      })
      .returning({ id: queuedOrders.id });
    if (!row) throw new Error('Queued order insert returned no row');
    return { status: 'QUEUED', queuedId: row.id, executeAt, estimate };
  });
}

function reject(reason: string, field?: string): QueueOrderResult {
  return { status: 'REJECTED', orderId: null, reason, field };
}

interface PendingCommitments {
  /** Estimated debits of every queued BUY — cash the trader has already spoken for. */
  reservedPaise: Paise;
  buyCount: number;
  /** Shares of this instrument+product already queued to sell. */
  sellQuantity: number;
}

async function pendingCommitments(tx: DbOrTx, userId: string, instrumentId: number, product: Product): Promise<PendingCommitments> {
  const rows = await tx
    .select({ side: queuedOrders.side, product: queuedOrders.product, instrumentId: queuedOrders.instrumentId, quantity: queuedOrders.quantity, estimatedNetPaise: queuedOrders.estimatedNetPaise })
    .from(queuedOrders)
    .where(and(eq(queuedOrders.userId, userId), eq(queuedOrders.status, 'QUEUED')));
  const out: PendingCommitments = { reservedPaise: ZERO, buyCount: 0, sellQuantity: 0 };
  for (const r of rows) {
    if (r.side === 'BUY') {
      out.reservedPaise = add(out.reservedPaise, fromDb(r.estimatedNetPaise));
      out.buyCount += 1;
    } else if (r.instrumentId === instrumentId && r.product === product) {
      out.sellQuantity += r.quantity;
    }
  }
  return out;
}

/** Cash spoken for by queued BUYs — shown next to Available so the trader sees what is left to queue. */
export async function reservedForQueued(userId: string, conn: DbOrTx = db): Promise<Paise> {
  return (await pendingCommitments(conn, userId, 0, 'CNC')).reservedPaise;
}

// ── Cancel ─────────────────────────────────────────────────────────────────

/** True if the row was still queued and is now cancelled. False if it had already resolved (or is not yours). */
export async function cancelQueuedOrder(userId: string, id: number, now: Date, conn: DbOrTx = db): Promise<boolean> {
  const done = await conn
    .update(queuedOrders)
    .set({ status: 'CANCELLED', resolvedAt: now, resolution: 'Cancelled by you before the open' })
    .where(and(eq(queuedOrders.id, id), eq(queuedOrders.userId, userId), eq(queuedOrders.status, 'QUEUED')))
    .returning({ id: queuedOrders.id });
  return done.length === 1;
}

// ── List ───────────────────────────────────────────────────────────────────

export interface QueuedOrderRow {
  queued: QueuedOrder;
  instrument: Instrument;
}

export async function listQueuedOrders(userId: string, opts: { status?: 'QUEUED' | 'all'; limit?: number } = {}, conn: DbOrTx = db): Promise<QueuedOrderRow[]> {
  const status = opts.status ?? 'QUEUED';
  const rows = await conn
    .select({ queued: queuedOrders, instrument: instruments })
    .from(queuedOrders)
    .innerJoin(instruments, eq(instruments.id, queuedOrders.instrumentId))
    .where(status === 'all' ? eq(queuedOrders.userId, userId) : and(eq(queuedOrders.userId, userId), eq(queuedOrders.status, 'QUEUED')))
    .orderBy(asc(queuedOrders.executeAt), asc(queuedOrders.id))
    .limit(opts.limit ?? 100);
  return rows;
}

// ── Fill ───────────────────────────────────────────────────────────────────

/**
 * The opening price the session has actually produced, or null while the
 * feed has not caught up. Yahoo's chart meta carries the day's open once the
 * first candle exists; with the ~15 minute delay that is around 09:30. The
 * quote must be from today's session (its own timestamp, not fetch time) and
 * from after 09:15, or the "open" may be a pre-open indicative price.
 */
export function sessionOpenPrice(quote: Quote | null | undefined, tradingDay: string): Paise | null {
  if (!quote || !quote.dayOpenPaise || quote.dayOpenPaise <= 0) return null;
  if (istDateKey(quote.quoteTime) !== tradingDay) return null;
  if (istParts(quote.quoteTime).minutesOfDay < SESSION_BOUNDARIES.normalStart) return null;
  return quote.dayOpenPaise;
}

export interface FillQueuedDeps {
  marketClock: MarketClock;
  /** Quotes for the instruments that have requests today, keyed by instrument id. */
  getQuotes: (targets: { id: number; symbol: string; exchange: Exchange }[]) => Promise<Map<number, Quote>>;
  getRates: (userId: string) => Promise<ChargeRates>;
  /** Restrict to one trader — the in-app "fill now" button. The job fills everyone. */
  userId?: string;
  /** Splits and dividends for a scrip, from the provider — applied before anything fills at the open. */
  getEvents?: (instrument: Instrument) => Promise<IngestedAction[]>;
  conn?: Db;
  log?: (message: string) => void;
}

export interface FillQueuedSummary {
  filled: number;
  rejected: number;
  expired: number;
  /** Requests for today whose opening price has not come through yet — try again later. */
  waiting: number;
  /** Requests for a later session. */
  future: number;
  /** The job ran outside market hours and did nothing. */
  marketClosed: boolean;
}

export async function fillQueuedOrders(deps: FillQueuedDeps): Promise<FillQueuedSummary> {
  const conn = deps.conn ?? db;
  const log = deps.log ?? (() => undefined);
  const { marketClock } = deps;
  const now = marketClock.now();
  const summary: FillQueuedSummary = { filled: 0, rejected: 0, expired: 0, waiting: 0, future: 0, marketClosed: false };

  if (!marketClock.acceptsOrders(now)) {
    summary.marketClosed = true;
    return summary;
  }
  const today = marketClock.tradingDayIST();
  const todayStart = marketClock.nextOpen(new Date(now.getTime() - SESSION_BOUNDARIES.normalStart * 60_000 - 1)); // 09:15 today
  // An ex-date split on file is applied first, or a queued SELL would close pre-split shares at the post-split open.
  await syncCorporateActions(conn, now, deps.getEvents, log);

  // Requests from a session that has passed without a fill: expire, never carry over.
  const expired = await conn
    .update(queuedOrders)
    .set({
      status: 'EXPIRED',
      resolvedAt: now,
      resolution: 'The session it was queued for passed without an opening price coming through. Queue it again if you still want it.',
    })
    .where(and(eq(queuedOrders.status, 'QUEUED'), lt(queuedOrders.executeAt, todayStart), ...(deps.userId ? [eq(queuedOrders.userId, deps.userId)] : [])))
    .returning({ id: queuedOrders.id });
  summary.expired = expired.length;
  if (expired.length) log(`expired ${expired.length} request(s) from earlier sessions`);

  const rows = await conn
    .select({ queued: queuedOrders, instrument: instruments })
    .from(queuedOrders)
    .innerJoin(instruments, eq(instruments.id, queuedOrders.instrumentId))
    .where(and(eq(queuedOrders.status, 'QUEUED'), ...(deps.userId ? [eq(queuedOrders.userId, deps.userId)] : [])))
    .orderBy(asc(queuedOrders.id));
  // Resting LIMIT orders are decided on bars by `automation.ts`; this pass fills the market orders at the open.
  const market = rows.filter((r) => r.queued.orderType === 'MARKET');
  const due = market.filter((r) => istDateKey(r.queued.executeAt) === today);
  summary.future = market.length - due.length;
  if (due.length === 0) return summary;

  const targets = [...new Map(due.map((r) => [r.instrument.id, { id: r.instrument.id, symbol: r.instrument.symbol, exchange: r.instrument.exchange as Exchange }])).values()];
  const quotes = await deps.getQuotes(targets);
  const ratesByUser = new Map<string, ChargeRates>();
  const closedFor = new Set<string>();

  for (const { queued, instrument } of due) {
    const quote = quotes.get(instrument.id);
    const openPaise = sessionOpenPrice(quote, today);
    if (!quote || openPaise === null) {
      summary.waiting += 1;
      log(`#${queued.id} ${instrument.symbol}: no opening price yet (quote ${quote ? formatIST(quote.quoteTime) : 'missing'})`);
      continue;
    }
    let rates = ratesByUser.get(queued.userId);
    if (!rates) {
      rates = await deps.getRates(queued.userId);
      ratesByUser.set(queued.userId, rates);
    }
    const input: OrderInput = {
      instrumentId: instrument.id,
      side: queued.side as Side,
      product: queued.product as Product,
      orderType: queued.orderType as OrderInput['orderType'],
      limitPrice: queued.limitPricePaise === null ? null : fromDb(queued.limitPricePaise),
      quantity: queued.quantity,
      thesis: queued.thesis,
      setupTag: queued.setupTag as OrderInput['setupTag'],
      conviction: queued.conviction,
      emotionPre: queued.emotionPre as OrderInput['emotionPre'],
      plannedSl: queued.stoplossPaise === null ? null : fromDb(queued.stoplossPaise),
      plannedTarget: queued.targetPaise === null ? null : fromDb(queued.targetPaise),
      mistakes: (queued.mistakes ?? []) as OrderInput['mistakes'],
      lesson: queued.lesson,
    };
    try {
      const result = await placeMarketOrder(
        {
          userId: queued.userId,
          instrument,
          input,
          quote: { ...quote, ltpPaise: openPaise, quoteTime: queued.executeAt },
          rates,
          marketClock,
          isSeedData: queued.isSeedData,
          queued: { id: queued.id, queuedAt: queued.queuedAt },
        },
        { conn },
      );
      if (result.status === 'FILLED') {
        summary.filled += 1;
        if (result.positionStatus === 'CLOSED') closedFor.add(queued.userId);
        log(`#${queued.id} ${queued.side} ${queued.quantity} ${instrument.symbol}: filled @ ${formatPaise(result.preview.fill.fillPaise)} (open ${formatPaise(openPaise)})`);
      } else {
        summary.rejected += 1;
        if (result.orderId === null) {
          // Refused before the transaction (delisted, no longer tradeable): no order row, so resolve the request here.
          await conn
            .update(queuedOrders)
            .set({ status: 'REJECTED', resolvedAt: now, resolution: result.reason })
            .where(and(eq(queuedOrders.id, queued.id), eq(queuedOrders.status, 'QUEUED')));
        }
        log(`#${queued.id} ${queued.side} ${queued.quantity} ${instrument.symbol}: rejected — ${result.reason}`);
      }
    } catch (error) {
      // A cancel that raced the fill, or a database error: the request keeps its state; the next run sees it.
      log(`#${queued.id} ${instrument.symbol}: ${error instanceof Error ? error.message : String(error)}`);
      summary.waiting += 1;
    }
  }
  // A queued SELL that closed a position changed the analytics, like any other close.
  for (const userId of closedFor) {
    try {
      await refreshAnalytics(userId, now, conn);
    } catch (error) {
      log(`analytics refresh for ${userId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return summary;
}

/** Instrument ids of a user's live requests — the watchlist marks them. */
export async function queuedInstrumentIds(userId: string, conn: DbOrTx = db): Promise<Set<number>> {
  const rows = await conn.select({ id: queuedOrders.instrumentId }).from(queuedOrders).where(and(eq(queuedOrders.userId, userId), eq(queuedOrders.status, 'QUEUED')));
  return new Set(rows.map((r) => r.id));
}

