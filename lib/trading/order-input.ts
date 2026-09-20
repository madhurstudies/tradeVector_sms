/**
 * What the trade window submits (Charter §13), validated identically on the
 * client and the server. The journal fields are part of the order, not an
 * afterthought: a thesis is required before the order exists (decision 16),
 * and the planned stop and target are captured at entry because that is the
 * only moment they can be captured honestly.
 */

import { z } from 'zod';

import type { Side } from '@/lib/charges/types';
import { tickPaiseFor } from '@/lib/market/tick';
import { ZERO, abs, formatPaise, parseRupees, ratioBps, sub, type Paise } from '@/lib/money';

export const SETUP_TAGS = ['breakout', 'pullback', 'reversal', 'trend', 'range', 'earnings', 'news', 'other'] as const;
export type SetupTag = (typeof SETUP_TAGS)[number];

export const EMOTIONS = ['calm', 'confident', 'fomo', 'anxious', 'bored', 'revenge'] as const;
export type Emotion = (typeof EMOTIONS)[number];

/** What went wrong, ticked at exit. Charter §9 `journal_entries.mistakes`. */
export const MISTAKE_TAGS = ['moved_sl', 'oversized', 'no_plan', 'early_exit', 'late_exit', 'chased_entry', 'revenge', 'ignored_sl'] as const;
export type MistakeTag = (typeof MISTAKE_TAGS)[number];

export const MAX_QUANTITY = 1_000_000;
export const LESSON_MAX = 500;
export const THESIS_MIN = 10;
export const THESIS_MAX = 1000;

/** A rupee amount typed into a form, or blank. Blank is `null`, not an error. */
const optionalRupees = z
  .string()
  .trim()
  .transform((raw, ctx) => {
    if (raw === '') return null;
    const p = parseRupees(raw);
    if (p === null || p <= 0) {
      ctx.addIssue({ code: 'custom', message: 'Enter a price in rupees, e.g. 1230.50' });
      return z.NEVER;
    }
    return p;
  });

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .trim()
    .transform((raw, ctx) => {
      if (raw === '') return null;
      if (!(values as readonly string[]).includes(raw)) {
        ctx.addIssue({ code: 'custom', message: 'Pick one of the options' });
        return z.NEVER;
      }
      return raw as T[number];
    });

export const orderInputSchema = z.object({
  instrumentId: z.coerce.number().int().positive('Pick an instrument'),
  side: z.enum(['BUY', 'SELL'], { message: 'Choose buy or sell' }),
  product: z.enum(['CNC', 'MIS'], { message: 'Choose CNC or MIS' }),
  /** MARKET fills now (or at the next open); LIMIT rests at `limitPrice` until the session ends. */
  orderType: z
    .string()
    .trim()
    .transform((raw) => (raw === '' ? 'MARKET' : raw))
    .pipe(z.enum(['MARKET', 'LIMIT'], { message: 'Choose market or limit' })),
  limitPrice: optionalRupees,
  quantity: z.coerce
    .number({ message: 'Quantity must be a whole number' })
    .int('Quantity must be a whole number')
    .min(1, 'Quantity must be at least 1')
    .max(MAX_QUANTITY, `Quantity must be at most ${MAX_QUANTITY.toLocaleString('en-IN')}`),
  thesis: z
    .string()
    .trim()
    .min(THESIS_MIN, `Write at least ${THESIS_MIN} characters — why this trade, why now`)
    .max(THESIS_MAX, `Keep the thesis under ${THESIS_MAX} characters`),
  setupTag: optionalEnum(SETUP_TAGS),
  conviction: z
    .string()
    .trim()
    .transform((raw, ctx) => {
      if (raw === '') return null;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > 5) {
        ctx.addIssue({ code: 'custom', message: 'Conviction is 1 to 5' });
        return z.NEVER;
      }
      return n;
    }),
  emotionPre: optionalEnum(EMOTIONS),
  plannedSl: optionalRupees,
  plannedTarget: optionalRupees,
  mistakes: z
    .array(z.string().trim())
    .transform((raw, ctx) => {
      const tags = [...new Set(raw.filter((t) => t !== ''))];
      if (tags.some((t) => !(MISTAKE_TAGS as readonly string[]).includes(t))) {
        ctx.addIssue({ code: 'custom', message: 'Unknown mistake tag' });
        return z.NEVER;
      }
      return tags as MistakeTag[];
    }),
  lesson: z.string().trim().max(LESSON_MAX, `Keep the lesson under ${LESSON_MAX} characters`).transform((v) => (v === '' ? null : v)),
});

export type OrderInput = z.infer<typeof orderInputSchema>;

/** A limit price must exist for a LIMIT order and sit on the scrip's tick. */
export function checkLimit(orderType: OrderInput['orderType'], limitPrice: Paise | null): string | null {
  if (orderType !== 'LIMIT') return null;
  if (limitPrice === null || limitPrice <= 0) return 'A limit order needs a limit price';
  const tick = tickPaiseFor(limitPrice);
  if (limitPrice % tick !== 0) return `Limit price must be a multiple of ${formatPaise(tick)} at this price`;
  return null;
}

export interface ParsedOrderInput {
  data?: OrderInput;
  errors?: Record<string, string>;
  /** Raw strings, echoed back so a failed submit keeps what was typed. */
  values: Record<string, string>;
}

const FIELDS = ['instrumentId', 'side', 'product', 'orderType', 'limitPrice', 'quantity', 'thesis', 'setupTag', 'conviction', 'emotionPre', 'plannedSl', 'plannedTarget', 'lesson'] as const;

export function parseOrderInput(formData: FormData): ParsedOrderInput {
  const values: Record<string, string> = {};
  for (const f of FIELDS) values[f] = String(formData.get(f) ?? '');
  const mistakes = formData.getAll('mistakes').map((m) => String(m));

  const result = orderInputSchema.safeParse({ ...values, mistakes });
  if (result.success) return { data: result.data, values };

  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? 'form');
    errors[key] ??= issue.message;
  }
  return { errors, values };
}

/**
 * The stop and target must sit on the right sides of the price for the
 * direction: below and above for a long, above and below for a short.
 * Either may be blank — the plan is optional metadata in v0.1; only its
 * geometry is checked.
 */
export function checkPlan(side: Side, referencePaise: Paise, sl: Paise | null, target: Paise | null): Record<string, string> {
  const errors: Record<string, string> = {};
  const long = side === 'BUY';
  if (sl !== null && (long ? sl >= referencePaise : sl <= referencePaise)) {
    errors.plannedSl = long ? 'Stop loss must be below the current price' : 'Stop loss must be above the current price';
  }
  if (target !== null && (long ? target <= referencePaise : target >= referencePaise)) {
    errors.plannedTarget = long ? 'Target must be above the current price' : 'Target must be below the current price';
  }
  return errors;
}

export interface RiskReward {
  riskPerSharePaise: Paise;
  rewardPerSharePaise: Paise;
  /** Reward ÷ risk — "1 : 1.91" in the mockup. Null when either leg is missing. */
  ratio: number | null;
}

export function riskReward(entryPaise: Paise, sl: Paise | null, target: Paise | null): RiskReward | null {
  if (sl === null && target === null) return null;
  const risk = sl === null ? null : abs(sub(entryPaise, sl));
  const reward = target === null ? null : abs(sub(target, entryPaise));
  return {
    riskPerSharePaise: risk ?? ZERO,
    rewardPerSharePaise: reward ?? ZERO,
    ratio: risk !== null && reward !== null && risk > 0 ? ratioBps(reward, risk) / 10_000 : null,
  };
}
