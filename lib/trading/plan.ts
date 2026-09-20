/**
 * Editing a position's stop and target after entry (Charter §9
 * `order_modifications`: "did you move your stop loss? this proves it").
 * The position row changes — it is not one of the append-only three — and
 * every change leaves a row against the entry order with the old and new
 * values and the reason you gave. Lowering a long's stop, or removing it,
 * marks the position `sl_widened`, which the analytics count as a lapse in
 * stop-loss adherence (Charter §15.3).
 */

import { and, asc, eq } from 'drizzle-orm';

import { db, type Db } from '@/lib/db';
import { orderModifications, positions, trades } from '@/lib/db/schema';
import { abs, formatPaise, fromDb, sub, type Paise } from '@/lib/money';
import { checkPlan } from './order-input';

export interface UpdatePlanRequest {
  userId: string;
  positionId: number;
  plannedSl: Paise | null;
  plannedTarget: Paise | null;
  reason: string;
  now: Date;
  /** The current price, when known: the stop must sit below it and the target above, or it would trigger at once. */
  ltpPaise?: Paise;
  conn?: Db;
}

export type UpdatePlanResult = { ok: true; changed: ('stoploss' | 'target')[] } | { ok: false; error: string; field?: string };

export async function updatePlan(req: UpdatePlanRequest): Promise<UpdatePlanResult> {
  const conn = req.conn ?? db;
  return conn.transaction(async (tx) => {
    const [pos] = await tx
      .select()
      .from(positions)
      .where(and(eq(positions.id, req.positionId), eq(positions.userId, req.userId), eq(positions.status, 'OPEN')))
      .for('update');
    if (!pos) return { ok: false, error: 'That position is not open, or not yours' };

    const reference = req.ltpPaise ?? fromDb(pos.avgEntryPaise);
    const errors = checkPlan('BUY', reference, req.plannedSl, req.plannedTarget);
    const first = Object.entries(errors)[0];
    if (first) return { ok: false, error: first[1], field: first[0] };

    const oldSl = pos.plannedSlPaise === null ? null : fromDb(pos.plannedSlPaise);
    const oldTarget = pos.plannedTargetPaise === null ? null : fromDb(pos.plannedTargetPaise);
    const changed: ('stoploss' | 'target')[] = [];
    if (oldSl !== req.plannedSl) changed.push('stoploss');
    if (oldTarget !== req.plannedTarget) changed.push('target');
    if (changed.length === 0) return { ok: true, changed };

    // The entry order carries the modification history.
    const [entry] = await tx
      .select({ orderId: trades.orderId })
      .from(trades)
      .where(and(eq(trades.positionId, pos.id), eq(trades.side, 'BUY')))
      .orderBy(asc(trades.id))
      .limit(1);
    if (!entry) return { ok: false, error: 'This position has no entry trade to record the change against' };

    const reason = req.reason.trim() || null;
    await tx.insert(orderModifications).values(
      changed.map((field) => ({
        orderId: entry.orderId,
        fieldChanged: field,
        oldValuePaise: field === 'stoploss' ? oldSl : oldTarget,
        newValuePaise: field === 'stoploss' ? req.plannedSl : req.plannedTarget,
        reason,
        isSeedData: pos.isSeedData,
        createdAt: req.now,
      })),
    );

    // A long's stop is widened when it moves down, or disappears.
    const widened = oldSl !== null && (req.plannedSl === null || req.plannedSl < oldSl);
    const avg = fromDb(pos.avgEntryPaise);
    await tx
      .update(positions)
      .set({
        plannedSlPaise: req.plannedSl,
        plannedTargetPaise: req.plannedTarget,
        // R is measured against the risk taken at entry (Charter §9.3): a trailed stop never rewrites it; a stop set late defines it.
        riskPerSharePaise: pos.riskPerSharePaise ?? (req.plannedSl === null ? null : abs(sub(avg, req.plannedSl))),
        // The new plan dates from now; the bar it lands in is skipped like an entry bar. The caller (`updatePlanAction`) has
        // just judged the old plan on every bar before this, so nothing the old plan owed is lost.
        stopsCheckedAt: req.now,
        ...(widened ? { slWidened: true } : {}),
      })
      .where(eq(positions.id, pos.id));
    return { ok: true, changed };
  });
}

/** For the UI: what changed, in words. */
export function describePlanChange(field: 'stoploss' | 'target', oldValue: Paise | null, newValue: Paise | null): string {
  const name = field === 'stoploss' ? 'Stop loss' : 'Target';
  if (oldValue === null && newValue !== null) return `${name} set to ${formatPaise(newValue)}`;
  if (oldValue !== null && newValue === null) return `${name} removed (was ${formatPaise(oldValue)})`;
  return `${name} moved ${formatPaise(oldValue!)} → ${formatPaise(newValue!)}`;
}
