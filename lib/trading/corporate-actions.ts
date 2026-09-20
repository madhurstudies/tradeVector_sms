/**
 * Corporate actions (Charter §6) — the silent killer, handled three ways:
 *
 *  1. Ingest: Yahoo's chart endpoint lists splits and dividends as `events`;
 *     the automation asks for them for every scrip you hold and records
 *     them in `corporate_actions` (source 'yahoo'). You can also enter one
 *     by hand under Settings (source 'manual').
 *  2. Apply: on or after the ex-date, an unapplied split or bonus rescales
 *     every open position in that scrip (quantity up, average and plan
 *     prices down, cost unchanged); a dividend credits cash to the ledger
 *     for every open CNC position. Only shares held before the ex-date are
 *     entitled — Yahoo lists three months of events, so a scrip bought
 *     after its split must not be rescaled again. Each application is
 *     recorded once.
 *  3. Flag: a scrip that gapped more than 25 % overnight with no known
 *     action is shown with a warning, so a missed split never sits silently
 *     in your P&L.
 *
 * Ratios follow the exchange's wording: split `1:5` = one share becomes
 * five (from=1, to=5); bonus `1:2` = one extra share for every two held
 * (from=1 bonus, to=2 held). Fractional entitlements are floored — the
 * real company pays those in cash; here the paise stay in the average.
 */

import { and, asc, eq, gte, isNull, lte, or } from 'drizzle-orm';

import type { Db, DbOrTx } from '@/lib/db';
import { corporateActions, instruments, ledgerEntries, positions, trades, type CorporateAction, type Instrument } from '@/lib/db/schema';
import { lockUserCash, readBalance } from '@/lib/db/queries/funds';
import type { CorporateEvent, Quote } from '@/lib/market/provider';
import { ZERO, abs, add, divRound, formatPaise, fromDb, ratioBps, sub, times, type Paise } from '@/lib/money';
import { istDateKey, istDayStart } from '@/lib/time/ist';

export type ActionType = 'SPLIT' | 'BONUS' | 'DIVIDEND';

/** Numerator / denominator of the quantity multiplier for a split or bonus. */
export function quantityFactor(action: Pick<CorporateAction, 'actionType' | 'ratioFrom' | 'ratioTo'>): { num: number; den: number } | null {
  const from = action.ratioFrom ?? 0;
  const to = action.ratioTo ?? 0;
  if (from <= 0 || to <= 0) return null;
  if (action.actionType === 'SPLIT') return { num: to, den: from };
  if (action.actionType === 'BONUS') return { num: from + to, den: to };
  return null;
}

export interface Rescaled {
  quantity: number;
  avgEntryPaise: Paise;
  plannedSlPaise: Paise | null;
  plannedTargetPaise: Paise | null;
  riskPerSharePaise: Paise | null;
}

/**
 * A position after a split or bonus: more shares, the same money. Pure.
 * `eligible` is how many of its shares were held before the ex-date — the
 * rest (bought after it, at post-split prices) keep their count.
 */
export function rescalePosition(p: { quantity: number; avgEntryPaise: Paise; plannedSlPaise: Paise | null; plannedTargetPaise: Paise | null }, factor: { num: number; den: number }, eligible = p.quantity): Rescaled {
  const quantity = p.quantity - eligible + Math.floor((eligible * factor.num) / factor.den);
  if (quantity <= 0) throw new RangeError('A corporate action cannot leave a position with no shares');
  const cost = times(p.avgEntryPaise, p.quantity);
  const avgEntryPaise = divRound(cost, quantity);
  const scale = (v: Paise | null): Paise | null => (v === null ? null : divRound(times(v, factor.den), factor.num));
  const plannedSlPaise = scale(p.plannedSlPaise);
  return {
    quantity,
    avgEntryPaise,
    plannedSlPaise,
    plannedTargetPaise: scale(p.plannedTargetPaise),
    riskPerSharePaise: plannedSlPaise === null ? null : abs(sub(avgEntryPaise, plannedSlPaise)),
  };
}

/** Charter §6 heuristic: a 25 % overnight move with nothing on file is a corporate action until proven otherwise. */
export const GAP_FLAG_BPS = 2_500;

export function overnightGapBps(quote: Pick<Quote, 'dayOpenPaise' | 'prevClosePaise'>): number | null {
  if (!quote.dayOpenPaise || !quote.prevClosePaise || quote.prevClosePaise <= 0) return null;
  return ratioBps(sub(quote.dayOpenPaise, quote.prevClosePaise), quote.prevClosePaise);
}

export function looksLikeCorporateAction(quote: Pick<Quote, 'dayOpenPaise' | 'prevClosePaise'>): boolean {
  const bps = overnightGapBps(quote);
  return bps !== null && Math.abs(bps) >= GAP_FLAG_BPS;
}

// ── Ingest ─────────────────────────────────────────────────────────────────

export type IngestedAction = CorporateEvent;

/** Record actions that are not yet on file. Returns how many were new. */
export async function recordActions(instrumentId: number, actions: readonly IngestedAction[], source: 'yahoo' | 'manual', conn: DbOrTx): Promise<number> {
  let added = 0;
  for (const a of actions) {
    const inserted = await conn
      .insert(corporateActions)
      .values({
        instrumentId,
        actionType: a.actionType,
        exDate: a.exDate,
        ratioFrom: a.ratioFrom ?? null,
        ratioTo: a.ratioTo ?? null,
        amountPaise: a.amountPaise ?? null,
        source,
        notes: a.actionType === 'DIVIDEND' ? `${formatPaise(a.amountPaise ?? ZERO)} per share` : `${a.ratioFrom}:${a.ratioTo}`,
      })
      .onConflictDoNothing({ target: [corporateActions.instrumentId, corporateActions.actionType, corporateActions.exDate] })
      .returning({ id: corporateActions.id });
    added += inserted.length;
  }
  return added;
}

// ── Apply ──────────────────────────────────────────────────────────────────

export interface AppliedSummary {
  splits: number;
  dividends: number;
  /** Positions rescaled or credited. */
  positionsTouched: number;
}

/**
 * Apply every unapplied action whose ex-date has arrived to every open
 * position in its scrip, for the shares held before that date. Always for
 * everyone at once. The action row is claimed first, inside the transaction
 * that applies it, so two runs in flight (the job and a page's check) cannot
 * both credit a dividend; a row that cannot be applied stays unapplied and
 * visible, and never stops the rest of the run.
 */
export async function applyDueActions(conn: Db, now: Date, log: (message: string) => void = () => undefined): Promise<AppliedSummary> {
  const today = istDateKey(now);
  const summary: AppliedSummary = { splits: 0, dividends: 0, positionsTouched: 0 };
  const due = await conn
    .select()
    .from(corporateActions)
    .where(and(isNull(corporateActions.appliedAt), lte(corporateActions.exDate, today)))
    .orderBy(corporateActions.exDate, corporateActions.id);

  for (const action of due) {
    const factor = action.actionType === 'DIVIDEND' ? null : quantityFactor(action);
    if (action.actionType !== 'DIVIDEND' && !factor) continue; // a malformed manual entry: leave it unapplied and visible
    try {
      await conn.transaction(async (tx) => {
        const claimed = await tx
          .update(corporateActions)
          .set({ appliedAt: now })
          .where(and(eq(corporateActions.id, action.id), isNull(corporateActions.appliedAt)))
          .returning({ id: corporateActions.id });
        if (claimed.length === 0) return; // another run got here first
        // A dividend is owed to whoever held on the ex-date, even if they sold that day; a split can only rescale shares still held.
        const dividend = action.actionType === 'DIVIDEND';
        const inScope = dividend ? or(eq(positions.status, 'OPEN'), gte(positions.closedAt, istDayStart(action.exDate)))! : eq(positions.status, 'OPEN');
        const held = await tx
          .select({ id: positions.id, userId: positions.userId })
          .from(positions)
          .where(and(eq(positions.instrumentId, action.instrumentId), inScope))
          .orderBy(asc(positions.userId), asc(positions.id)); // one lock order for every run: no deadlock between two actions
        for (const { id, userId } of held) {
          // The cash lock is what serialises this with `placeMarketOrder`, which may be closing the same position; read it again once held.
          await lockUserCash(tx, userId);
          const [p] = await tx.select().from(positions).where(and(eq(positions.id, id), inScope));
          if (!p) continue;
          const since = await legsSince(tx, p.id, action.exDate);
          // A dividend: the net shares held on the ex-date. A split: the shares still held that were not bought after it —
          // a post-ex-date buy is already in new shares, whatever was sold meanwhile.
          const eligible = dividend ? p.quantity - since.net : p.quantity - since.bought;
          if (eligible <= 0) continue;
          if (dividend) {
            const perShare = fromDb(action.amountPaise);
            if (p.product !== 'CNC' || perShare <= 0) continue;
            const cash = await readBalance(tx, p.userId);
            const amount = times(perShare, eligible);
            await tx.insert(ledgerEntries).values({
              userId: p.userId,
              entryType: 'DIVIDEND',
              amountPaise: amount,
              balanceAfter: add(cash, amount),
              referenceType: 'corporate_action',
              referenceId: action.id,
              description: `Dividend ${formatPaise(perShare)} × ${eligible} on position #${p.id} (ex-date ${action.exDate})`,
              createdAt: now,
              isSeedData: p.isSeedData,
            });
          } else {
            const r = rescalePosition({ quantity: p.quantity, avgEntryPaise: fromDb(p.avgEntryPaise), plannedSlPaise: p.plannedSlPaise === null ? null : fromDb(p.plannedSlPaise), plannedTargetPaise: p.plannedTargetPaise === null ? null : fromDb(p.plannedTargetPaise) }, factor!, eligible);
            await tx.update(positions).set({ quantity: r.quantity, avgEntryPaise: r.avgEntryPaise, plannedSlPaise: r.plannedSlPaise, plannedTargetPaise: r.plannedTargetPaise, riskPerSharePaise: r.riskPerSharePaise }).where(eq(positions.id, p.id));
          }
          summary.positionsTouched += 1;
        }
        if (dividend) summary.dividends += 1;
        else summary.splits += 1;
      });
    } catch (error) {
      // Rolled back, still unapplied (a consolidation that would zero a holding): say so, go on.
      log(`corporate action #${action.id} (${action.actionType} ex ${action.exDate}) not applied — ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return summary;
}

/**
 * Step one of every run that can move money on a scrip: record the
 * provider's events for every scrip anyone holds (when the caller has a
 * provider for them), then apply whatever is due. Idempotent, global.
 */
export async function syncCorporateActions(conn: Db, now: Date, getEvents: ((instrument: Instrument) => Promise<IngestedAction[]>) | undefined, log: (message: string) => void): Promise<{ recorded: number; applied: AppliedSummary }> {
  let recorded = 0;
  if (getEvents) {
    const held = await conn
      .selectDistinct({ instrument: instruments })
      .from(positions)
      .innerJoin(instruments, eq(instruments.id, positions.instrumentId))
      .where(eq(positions.status, 'OPEN'));
    for (const { instrument } of held) {
      try {
        recorded += await recordActions(instrument.id, await getEvents(instrument), 'yahoo', conn);
      } catch (error) {
        log(`${instrument.symbol}: events unavailable — ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  const applied = await applyDueActions(conn, now, log);
  if (applied.splits + applied.dividends) log(`corporate actions: ${applied.splits} split/bonus, ${applied.dividends} dividend, ${applied.positionsTouched} position(s) touched`);
  return { recorded, applied };
}

/**
 * This position's legs on or after `exDate` (IST): shares bought, and the
 * net of buys and sells — the ones not entitled to that day's action. Legs
 * are counted in the units they were executed in; the position's quantity
 * is in current units, which agree unless a later split was applied before
 * an earlier-dated action arrived.
 * ponytail: good enough while actions arrive in ex-date order; rescale each
 * leg by the splits between if late recordings ever matter.
 */
async function legsSince(tx: DbOrTx, positionId: number, exDate: string): Promise<{ bought: number; net: number }> {
  const from = istDayStart(exDate).getTime();
  const legs = await tx.select({ side: trades.side, quantity: trades.quantity, quoteTime: trades.quoteTime, executedAt: trades.executedAt }).from(trades).where(eq(trades.positionId, positionId));
  // A leg is dated by the price it filled at (a bar, the open), not by when a late job wrote it.
  const out = { bought: 0, net: 0 };
  for (const l of legs) {
    if ((l.quoteTime ?? l.executedAt).getTime() < from) continue;
    if (l.side === 'BUY') out.bought += l.quantity;
    out.net += l.side === 'BUY' ? l.quantity : -l.quantity;
  }
  return out;
}
