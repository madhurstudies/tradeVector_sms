/**
 * The things that happen without you pressing a button (Charter §5.2,
 * §4.4, §6; decisions 21 and 26):
 *
 *  1. Corporate actions with an ex-date that has arrived are applied.
 *  2. Resting LIMIT orders due this session fill on the first bar that
 *     reaches the limit.
 *  3. Open positions with a stop or target exit on the first bar that
 *     touches one — the walk resumes from `stops_checked_at`, so a fill at
 *     10:32 is at the 10:32 bar whether this runs at 10:33 or 15:40.
 *  4. After 15:30, every MIS position still open is squared off at the
 *     15:20 bar with the broker's ₹50 + GST penalty (overdue ones — a day
 *     the job missed — at that day's 15:20). Its stop and target are only
 *     judged on bars before that: the square-off comes first.
 *
 * All of it goes through `placeMarketOrder` with `execution` set, so the
 * rows it writes are the rows a manual close would write. Runs from the
 * job (`scripts/jobs/automation.ts`, everyone) and from the pages during
 * the session ("check now", one trader). Idempotent: every effect is
 * guarded by state that the effect itself changes.
 */

import { and, asc, eq, isNotNull, isNull, lt, or } from 'drizzle-orm';

import { getCandlesCached, timeframeCovering } from '@/lib/market/candles';
import { TIMEFRAMES } from '@/lib/market/timeframes';
import type { ChargeRates, Exchange, Product, Side } from '@/lib/charges/types';
import { db, type Db } from '@/lib/db';
import { instruments, positions, queuedOrders, type Instrument, type Position, type QueuedOrder } from '@/lib/db/schema';
import { SESSION_BOUNDARIES, type MarketClock } from '@/lib/market/market-clock';
import type { Candle, Quote, QuoteProvider } from '@/lib/market/provider';
import { instrumentsWithActionBetween } from '@/lib/db/queries/corporate-actions';
import { add, formatPaise, fromDb, pctOf, type Paise } from '@/lib/money';
import { istDateKey, istDayStart, istParts } from '@/lib/time/ist';
import { refreshAnalytics } from '@/lib/analytics/cache';
import { looksLikeCorporateAction, overnightGapBps, syncCorporateActions, type IngestedAction } from './corporate-actions';
import type { OrderInput } from './order-input';
import { QueuedOrderGoneError, placeMarketOrder } from './place-order';
import { SQUAREOFF_MINUTE_OF_DAY, barsAfter, evaluateLimit, evaluateStop, squareOffReference } from './triggers';

export interface AutomationDeps {
  marketClock: MarketClock;
  provider: QuoteProvider;
  getRates: (userId: string) => Promise<ChargeRates>;
  /** ₹50 by default; from the user's charge profile. */
  getSquareOffPenalty: (userId: string) => Promise<Paise>;
  /** Splits and dividends for a scrip, from the provider's events — recorded before anything is judged. */
  getEvents?: (instrument: Instrument) => Promise<IngestedAction[]>;
  /** Today's quotes (open and previous close): a scrip that gapped ≥ 25 % with nothing on file has its plan left alone. */
  getQuotes?: (targets: { id: number; symbol: string; exchange: Exchange }[]) => Promise<Map<number, Quote>>;
  /** One trader (the in-session check) or everyone (the job). */
  userId?: string;
  conn?: Db;
  log?: (message: string) => void;
}

export interface AutomationSummary {
  corporateRecorded: number;
  corporateApplied: number;
  limitsFilled: number;
  limitsRejected: number;
  stopsHit: number;
  targetsHit: number;
  squaredOff: number;
  /** Things that could not be decided yet — no bars for the day, a cancel that raced a fill. */
  waiting: number;
}

export async function runAutomation(deps: AutomationDeps): Promise<AutomationSummary> {
  const conn = deps.conn ?? db;
  const log = deps.log ?? (() => undefined);
  const { marketClock } = deps;
  const now = marketClock.now();
  const today = marketClock.tradingDayIST();
  const live = marketClock.isLive(now);
  const candleDeps = { provider: deps.provider, now, live };
  const summary: AutomationSummary = { corporateRecorded: 0, corporateApplied: 0, limitsFilled: 0, limitsRejected: 0, stopsHit: 0, targetsHit: 0, squaredOff: 0, waiting: 0 };
  const exited = new Set<string>();
  const ratesByUser = new Map<string, ChargeRates>();
  const rates = async (userId: string) => {
    let r = ratesByUser.get(userId);
    if (!r) {
      r = await deps.getRates(userId);
      ratesByUser.set(userId, r);
    }
    return r;
  };

  // ── 1. Corporate actions — recorded from the provider, applied by every run ──
  // Applied before anything is evaluated, and by the in-session check too:
  // a stop judged against halved prices with the split still pending is
  // exactly the phantom loss Charter §6 warns about. Application is global
  // and idempotent (`applied_at`), so a scoped run applying it is safe.
  const synced = await syncCorporateActions(conn, now, deps.getEvents, log);
  summary.corporateRecorded = synced.recorded;
  summary.corporateApplied = synced.applied.splits + synced.applied.dividends;

  try {
    // ── 2. Resting limit orders for this session ──
    const resting = await conn
      .select({ queued: queuedOrders, instrument: instruments })
      .from(queuedOrders)
      .innerJoin(instruments, eq(instruments.id, queuedOrders.instrumentId))
      .where(and(eq(queuedOrders.status, 'QUEUED'), eq(queuedOrders.orderType, 'LIMIT'), ...(deps.userId ? [eq(queuedOrders.userId, deps.userId)] : [])))
      .orderBy(asc(queuedOrders.id));
    for (const { queued, instrument } of resting) {
      if (istDateKey(queued.executeAt) !== today) continue; // a later session's order, or one the expiry pass will catch
      const since = queued.executeAt.getTime() > now.getTime() ? now : queued.executeAt;
      const timeframe = timeframeCovering(sessionStart(since), now);
      const bars = await getCandlesCached(instrument.symbol, instrument.exchange as Exchange, timeframe, candleDeps);
      // An intraday limit is good until the broker's 15:20 square-off, not the 15:30 close.
      const candidates = barsFrom(bars, queued.executeAt, timeframe.stepSec * 1000).filter((b) => queued.product !== 'MIS' || istParts(b.start).minutesOfDay < SQUAREOFF_MINUTE_OF_DAY);
      const trigger = evaluateLimit(queued.side as Side, fromDb(queued.limitPricePaise), candidates);
      if (!trigger) continue;
      // The bar the order was placed in cannot say whether its open came before the order: the fill is the limit, never that open.
      const fillPaise = trigger.bar.start.getTime() <= queued.executeAt.getTime() ? fromDb(queued.limitPricePaise) : trigger.fillPaise;
      const input = inputFromQueued(queued, instrument);
      try {
        const result = await placeMarketOrder(
          {
            userId: queued.userId,
            instrument,
            input,
            quote: quoteAt(instrument, fillPaise, trigger.bar.start),
            rates: await rates(queued.userId),
            marketClock,
            isSeedData: queued.isSeedData,
            queued: { id: queued.id, queuedAt: queued.queuedAt },
            execution: { kind: 'LIMIT', barStart: trigger.bar.start, exact: true, pricePaise: fromDb(queued.limitPricePaise) },
          },
          { conn },
        );
        if (result.status === 'FILLED') {
          summary.limitsFilled += 1;
          if (result.positionStatus === 'CLOSED') exited.add(queued.userId);
          log(`limit #${queued.id} ${queued.side} ${queued.quantity} ${instrument.symbol}: filled @ ${formatPaise(result.preview.fill.fillPaise)} on the ${istTime(trigger.bar.start)} bar`);
        } else {
          summary.limitsRejected += 1;
          if (result.orderId === null) await conn.update(queuedOrders).set({ status: 'REJECTED', resolvedAt: now, resolution: result.reason }).where(and(eq(queuedOrders.id, queued.id), eq(queuedOrders.status, 'QUEUED')));
          log(`limit #${queued.id} ${instrument.symbol}: rejected — ${result.reason}`);
        }
      } catch (error) {
        summary.waiting += 1;
        log(`limit #${queued.id}: ${error instanceof QueuedOrderGoneError ? 'cancelled meanwhile' : error instanceof Error ? error.message : String(error)}`);
      }
    }

    // ── 3. Stops and targets on open positions with a plan ──
    const planned = await conn
      .select({ position: positions, instrument: instruments })
      .from(positions)
      .innerJoin(instruments, eq(instruments.id, positions.instrumentId))
      .where(and(eq(positions.status, 'OPEN'), or(isNotNull(positions.plannedSlPaise), isNotNull(positions.plannedTargetPaise)), ...(deps.userId ? [eq(positions.userId, deps.userId)] : [])))
      .orderBy(asc(positions.id));
    // Charter §6: a scrip that opened ≥ 25 % from its previous close with no action on file this week is a corporate action until
    // proven otherwise — judging a pre-split stop against halved prices is exactly the phantom loss the gap badge exists to prevent.
    const suspects = await gapSuspects(planned.map((r) => r.instrument), deps, conn, today);
    for (const row of planned) {
      const { instrument } = row;
      const gap = suspects.get(instrument.id);
      if (gap !== undefined) {
        summary.waiting += 1;
        log(`position #${row.position.id} ${instrument.symbol}: opened ${(gap / 100).toFixed(2)} % from the previous close with no corporate action on file — split? Its stop and target wait until one is recorded`);
        continue;
      }
      // Read the row again right before judging it: the plan and the cursor may have been edited since the list was made.
      const [position] = await conn.select().from(positions).where(and(eq(positions.id, row.position.id), eq(positions.status, 'OPEN')));
      if (!position || (position.plannedSlPaise === null && position.plannedTargetPaise === null)) continue;
      const since = position.stopsCheckedAt ?? position.openedAt;
      const { bars, stepMs } = await barsSince(instrument, since, now, today, candleDeps);
      // An MIS position's plan is live until the 15:20 square-off on its own day; step 4 owns everything after.
      const unseen = barsAfter(bars, since).filter((b) => position.product !== 'MIS' || (istDateKey(b.start) === istDateKey(position.openedAt) && istParts(b.start).minutesOfDay < SQUAREOFF_MINUTE_OF_DAY));
      if (unseen.length === 0) continue;
      const trigger = evaluateStop(
        { side: 'LONG', stopPaise: position.plannedSlPaise === null ? null : fromDb(position.plannedSlPaise), targetPaise: position.plannedTargetPaise === null ? null : fromDb(position.plannedTargetPaise) },
        unseen,
      );
      if (!trigger) {
        // The bar in progress was looked at but is not done: the cursor stops at the last complete one, so a touch later in that bar is still seen.
        // Compare-and-set on the cursor we read: a plan edit meanwhile moved it, and must not be walked back over.
        const complete = unseen.filter((b) => b.start.getTime() + stepMs(b) <= now.getTime());
        if (complete.length > 0) {
          await conn
            .update(positions)
            .set({ stopsCheckedAt: complete[complete.length - 1]!.start })
            .where(and(eq(positions.id, position.id), eq(positions.status, 'OPEN'), position.stopsCheckedAt === null ? isNull(positions.stopsCheckedAt) : eq(positions.stopsCheckedAt, position.stopsCheckedAt)));
        }
        continue;
      }
      const what = trigger.kind === 'SL_HIT' ? 'Stop loss' : 'Target';
      const level = trigger.kind === 'SL_HIT' ? position.plannedSlPaise! : position.plannedTargetPaise!;
      const result = await placeMarketOrder(
        {
          userId: position.userId,
          instrument,
          input: exitInput(instrument, position, `${what} ${formatPaise(fromDb(level))} hit on the ${istTime(trigger.bar.start)} bar (high ${formatPaise(trigger.bar.highPaise)}, low ${formatPaise(trigger.bar.lowPaise)}) — automatic exit as planned at entry`),
          quote: quoteAt(instrument, trigger.referencePaise, trigger.bar.start),
          rates: await rates(position.userId),
          marketClock,
          isSeedData: position.isSeedData,
          execution: { kind: trigger.kind, barStart: trigger.bar.start, exact: trigger.kind === 'TP_HIT', pricePaise: fromDb(level) },
        },
        { conn },
      );
      if (result.status === 'FILLED') {
        exited.add(position.userId);
        if (trigger.kind === 'SL_HIT') summary.stopsHit += 1;
        else summary.targetsHit += 1;
        log(`position #${position.id} ${instrument.symbol}: ${what.toLowerCase()} hit on the ${istTime(trigger.bar.start)} bar, exited @ ${formatPaise(result.preview.fill.fillPaise)}, net ${result.realisedNetPnlPaise === null ? '—' : formatPaise(result.realisedNetPnlPaise)}`);
      } else {
        summary.waiting += 1;
        log(`position #${position.id} ${instrument.symbol}: could not exit — ${result.reason}`);
      }
    }

    // ── 4. Square-off: MIS positions still open after their session ──
    const sessionOver = istParts(now).minutesOfDay >= SESSION_BOUNDARIES.normalEnd || !marketClock.isTradingDay(now);
    const mis = await conn
      .select({ position: positions, instrument: instruments })
      .from(positions)
      .innerJoin(instruments, eq(instruments.id, positions.instrumentId))
      .where(and(eq(positions.status, 'OPEN'), eq(positions.product, 'MIS'), ...(deps.userId ? [eq(positions.userId, deps.userId)] : []), ...(sessionOver ? [] : [lt(positions.openedAt, istDayStart(today))])))
      .orderBy(asc(positions.id));
    for (const { position, instrument } of mis) {
      // An overdue position (a day the job missed) closes at ITS day's 15:20; today's closes at today's.
      const day = istDateKey(position.openedAt) < today ? istDateKey(position.openedAt) : today;
      const dayStart = istDayStart(day);
      const bars = await getCandlesCached(instrument.symbol, instrument.exchange as Exchange, timeframeCovering(dayStart, now), candleDeps);
      const ref = squareOffReference(bars, day, istDateKey, (d) => istParts(d).minutesOfDay);
      if (!ref) {
        summary.waiting += 1;
        log(`position #${position.id} ${instrument.symbol}: no bars for ${day}; square-off waits`);
        continue;
      }
      const penalty = await deps.getSquareOffPenalty(position.userId);
      const r = await rates(position.userId);
      const penaltyWithGst = add(penalty, pctOf(penalty, r.gstPct));
      const result = await placeMarketOrder(
        {
          userId: position.userId,
          instrument,
          input: exitInput(instrument, position, `Auto square-off: MIS position not closed by 15:20 on ${day}; the broker closes it at the 15:20 price and charges ${formatPaise(penalty)} + GST`),
          quote: quoteAt(instrument, ref.referencePaise, ref.bar.start),
          rates: r,
          marketClock,
          isSeedData: position.isSeedData,
          execution: { kind: 'AUTO_SQUAREOFF', barStart: ref.bar.start, exact: false, penaltyPaise: penaltyWithGst },
        },
        { conn },
      );
      if (result.status === 'FILLED') {
        exited.add(position.userId);
        summary.squaredOff += 1;
        log(`position #${position.id} ${instrument.symbol}: squared off @ ${formatPaise(result.preview.fill.fillPaise)} (${day} 15:20), penalty ${formatPaise(penaltyWithGst)}`);
      } else {
        summary.waiting += 1;
        log(`position #${position.id} ${instrument.symbol}: square-off failed — ${result.reason}`);
      }
    }
  } finally {
    // Closed positions changed the analytics for these traders — even if a later step threw.
    for (const userId of exited) {
      try {
        await refreshAnalytics(userId, now, conn);
      } catch (error) {
        log(`analytics refresh for ${userId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  return summary;
}

/** Instrument id → overnight gap in bps for every scrip that looks like an unrecorded corporate action today. */
async function gapSuspects(held: readonly Instrument[], deps: AutomationDeps, conn: Db, today: string): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const unique = [...new Map(held.map((i) => [i.id, i])).values()];
  if (!deps.getQuotes || unique.length === 0) return out;
  const quotes = await deps.getQuotes(unique.map((i) => ({ id: i.id, symbol: i.symbol, exchange: i.exchange as Exchange })));
  const weekAgo = istDateKey(new Date(istDayStart(today).getTime() - 7 * 86_400_000));
  // Recorded is not enough: an action on file but not yet applied still leaves the plan in old prices for a moment.
  const explained = await instrumentsWithActionBetween(unique.map((i) => i.id), weekAgo, today, conn, { appliedOnly: true });
  for (const i of unique) {
    const quote = quotes.get(i.id);
    if (quote && !explained.has(i.id) && looksLikeCorporateAction(quote)) out.set(i.id, overnightGapBps(quote)!);
  }
  return out;
}

/** The session's 09:15 on the day of `at` — where a same-day limit starts looking. */
function sessionStart(at: Date): Date {
  return new Date(istDayStart(istDateKey(at)).getTime() + SESSION_BOUNDARIES.normalStart * 60_000);
}

/** Bars from the one containing `at` onward — a limit placed mid-bar may fill in that bar, never in the bar before it (a lagging feed's last bar is not "containing"). */
function barsFrom(bars: readonly Candle[], at: Date, stepMs: number): Candle[] {
  const t = at.getTime();
  const idx = bars.findIndex((b) => b.start.getTime() <= t && t < b.start.getTime() + stepMs);
  if (idx < 0) return bars.filter((b) => b.start.getTime() > t);
  return bars.slice(idx);
}

const ONE_MINUTE = TIMEFRAMES.find((t) => t.id === '1m')!;

/**
 * The bars a walk from `since` needs: the timeframe that reaches back to it,
 * and — when that is coarser than a minute — today on one-minute bars, so an
 * overnight position is judged as finely as one opened this morning. Coarse
 * bars are strictly after the cursor; a cursor written mid-day on a finer
 * timeframe can leave the tail of the coarse bar it sits in unwalked.
 * ponytail: bounded by one coarse bar, only when no run followed that day.
 */
async function barsSince(instrument: Instrument, since: Date, now: Date, today: string, candleDeps: Parameters<typeof getCandlesCached>[3]): Promise<{ bars: Candle[]; stepMs: (bar: Candle) => number }> {
  const coarse = timeframeCovering(since, now);
  const symbol = instrument.symbol;
  const exchange = instrument.exchange as Exchange;
  const bars = await getCandlesCached(symbol, exchange, coarse, candleDeps);
  if (coarse.id === '1m') return { bars, stepMs: () => 60_000 };
  const fine = (await getCandlesCached(symbol, exchange, ONE_MINUTE, candleDeps)).filter((b) => istDateKey(b.start) === today);
  if (fine.length === 0) return { bars, stepMs: () => coarse.stepSec * 1000 }; // the feed has no minute bars yet: the coarse ones will do
  // Today's coarse bars give way to the minute bars from the first minute the feed has; the ones that ended before it stay.
  const fineFrom = fine[0]!.start.getTime();
  const coarseStep = coarse.stepSec * 1000;
  return {
    bars: [...bars.filter((b) => istDateKey(b.start) !== today || b.start.getTime() + coarseStep <= fineFrom), ...fine],
    stepMs: (b) => (fine.includes(b) ? 60_000 : coarseStep),
  };
}

function quoteAt(instrument: Instrument, pricePaise: Paise, at: Date) {
  return {
    symbol: instrument.symbol,
    exchange: instrument.exchange as Exchange,
    ltpPaise: pricePaise,
    prevClosePaise: null,
    dayOpenPaise: null,
    dayHighPaise: null,
    dayLowPaise: null,
    volume: null,
    quoteTime: at,
    source: 'candle_reconstruct',
  };
}

function inputFromQueued(q: QueuedOrder, instrument: Instrument): OrderInput {
  return {
    instrumentId: instrument.id,
    side: q.side as Side,
    product: q.product as Product,
    orderType: 'LIMIT',
    limitPrice: fromDb(q.limitPricePaise),
    quantity: q.quantity,
    thesis: q.thesis,
    setupTag: q.setupTag as OrderInput['setupTag'],
    conviction: q.conviction,
    emotionPre: q.emotionPre as OrderInput['emotionPre'],
    plannedSl: q.stoplossPaise === null ? null : fromDb(q.stoplossPaise),
    plannedTarget: q.targetPaise === null ? null : fromDb(q.targetPaise),
    mistakes: (q.mistakes ?? []) as OrderInput['mistakes'],
    lesson: q.lesson,
  };
}

function exitInput(instrument: Instrument, position: Position, thesis: string): OrderInput {
  return {
    instrumentId: instrument.id,
    side: 'SELL',
    product: position.product as Product,
    orderType: 'MARKET',
    limitPrice: null,
    quantity: position.quantity,
    thesis,
    setupTag: null,
    conviction: null,
    emotionPre: null,
    plannedSl: null,
    plannedTarget: null,
    mistakes: [],
    lesson: null,
  };
}

function istTime(d: Date): string {
  const p = istParts(d);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}
