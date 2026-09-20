/**
 * The manual corporate-action form (Settings → Corporate actions), parsed
 * and validated here so the page and its tests agree. Pure. A split or
 * bonus takes the exchange's ratio (`1:5` split, `1:2` bonus); a dividend
 * takes the amount per share in rupees. The ex-date is an IST calendar day.
 */

import { z } from 'zod';

import type { CorporateEvent } from '@/lib/market/provider';
import { formatPaise, fromDb, parseRupees } from '@/lib/money';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `Date` rolls 30 Feb over to 2 Mar; a real date reads back as itself. */
function isRealDate(d: string): boolean {
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

export const corporateActionInputSchema = z
  .object({
    instrumentId: z.coerce.number().int().positive('Pick a scrip'),
    actionType: z.enum(['SPLIT', 'BONUS', 'DIVIDEND'], { message: 'Choose split, bonus or dividend' }),
    exDate: z
      .string()
      .trim()
      .regex(DATE, 'Enter the ex-date as YYYY-MM-DD')
      .refine(isRealDate, 'Not a real date'),
    ratioFrom: z.string().trim().optional(),
    ratioTo: z.string().trim().optional(),
    amount: z.string().trim().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.actionType === 'DIVIDEND') {
      const p = parseRupees(v.amount ?? '');
      if (p === null || p <= 0) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Enter the dividend per share in rupees, e.g. 5.50' });
      return;
    }
    const from = Number(v.ratioFrom);
    const to = Number(v.ratioTo);
    if (!Number.isInteger(from) || from <= 0) ctx.addIssue({ code: 'custom', path: ['ratioFrom'], message: 'Whole number, at least 1' });
    if (!Number.isInteger(to) || to <= 0) ctx.addIssue({ code: 'custom', path: ['ratioTo'], message: 'Whole number, at least 1' });
    if (v.actionType === 'SPLIT' && Number.isInteger(from) && Number.isInteger(to) && from > 0 && to > 0 && to <= from) {
      ctx.addIssue({ code: 'custom', path: ['ratioTo'], message: 'A split turns one share into more than one: 1:5 means one becomes five' });
    }
  });

export type CorporateActionInput = z.infer<typeof corporateActionInputSchema>;

export interface ParsedCorporateActionInput {
  data?: CorporateActionInput;
  event?: CorporateEvent;
  errors?: Record<string, string>;
  values: Record<string, string>;
}

const FIELDS = ['instrumentId', 'actionType', 'exDate', 'ratioFrom', 'ratioTo', 'amount'] as const;

export function parseCorporateActionInput(formData: FormData): ParsedCorporateActionInput {
  const values: Record<string, string> = {};
  for (const f of FIELDS) {
    const v = formData.get(f);
    values[f] = typeof v === 'string' ? v : '';
  }
  const result = corporateActionInputSchema.safeParse(values);
  if (!result.success) {
    const errors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (!(key in errors)) errors[key] = issue.message;
    }
    return { errors, values };
  }
  const d = result.data;
  const event: CorporateEvent =
    d.actionType === 'DIVIDEND'
      ? { actionType: 'DIVIDEND', exDate: d.exDate, amountPaise: parseRupees(d.amount ?? '')! }
      : { actionType: d.actionType, exDate: d.exDate, ratioFrom: Number(d.ratioFrom), ratioTo: Number(d.ratioTo) };
  return { data: d, event, values };
}

/** The exchange's wording of an action, for lists. */
export function describeCorporateEvent(e: { actionType: string; ratioFrom?: number | null; ratioTo?: number | null; amountPaise?: number | null }): string {
  if (e.actionType === 'DIVIDEND') return `Dividend ${e.amountPaise === null || e.amountPaise === undefined ? '—' : formatPaise(fromDb(e.amountPaise))} per share`;
  if (e.actionType === 'SPLIT') return `Split ${e.ratioFrom}:${e.ratioTo} — one share becomes ${e.ratioTo}`;
  return `Bonus ${e.ratioFrom}:${e.ratioTo} — ${e.ratioFrom} extra for every ${e.ratioTo} held`;
}
