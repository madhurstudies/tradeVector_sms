/**
 * The charge-profile editor's form (SPRINT week 4 Wednesday). Rates are
 * typed as PERCENTAGES because that is how the broker publishes them
 * ("0.1%", "0.00297%"), and stored as basis points because that is what the
 * engine and the schema use. The conversion shifts the decimal point as a
 * string — 0.00297 % must become exactly 0.297 bps, and floats would not.
 */

import { z } from 'zod';

import type { ChargeRates } from './types';
import { parseRupees, toRupeeString } from '@/lib/money';

const DECIMAL = /^\d+(\.\d+)?$/;

/** '0.00297' (%) → 0.297 (bps), exactly. Null when the text is not a non-negative decimal. */
export function pctTextToBps(text: string): number | null {
  const t = text.trim();
  if (!DECIMAL.test(t)) return null;
  const [whole = '0', frac = ''] = t.split('.');
  const digits = `${whole}${frac.padEnd(2, '0')}`; // shift two places
  const cut = digits.length - (frac.length > 2 ? frac.length - 2 : 0);
  const shifted = frac.length > 2 ? `${digits.slice(0, cut)}.${digits.slice(cut)}` : digits;
  return Number(shifted.replace(/^0+(?=\d)/, ''));
}

/** 0.297 (bps) → '0.00297' (%), for the form's initial values. */
export function bpsToPctText(bps: number): string {
  if (!Number.isFinite(bps) || bps < 0) throw new RangeError(`bps must be a non-negative number, got ${bps}`);
  const s = bps.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  const [whole = '0', frac = ''] = s.split('.');
  const padded = whole.padStart(3, '0');
  const cut = padded.length - 2;
  const out = `${padded.slice(0, cut)}.${padded.slice(cut)}${frac}`.replace(/^0+(?=\d)/, '').replace(/\.?0+$/, '');
  return out.endsWith('.') ? out.slice(0, -1) : out === '' ? '0' : out;
}

const pct = (max: number, label: string) =>
  z.string().transform((raw, ctx) => {
    const bps = pctTextToBps(raw);
    if (bps === null) {
      ctx.addIssue({ code: 'custom', message: `${label}: enter a percentage like 0.1` });
      return z.NEVER;
    }
    if (bps > max * 100) {
      ctx.addIssue({ code: 'custom', message: `${label}: at most ${max}%` });
      return z.NEVER;
    }
    return bps;
  });

const rupeesField = (max: number, label: string) =>
  z.string().transform((raw, ctx) => {
    const p = parseRupees(raw);
    if (p === null || p < 0) {
      ctx.addIssue({ code: 'custom', message: `${label}: enter rupees like 20 or 13.00` });
      return z.NEVER;
    }
    if (p > max * 100) {
      ctx.addIssue({ code: 'custom', message: `${label}: at most ₹${max}` });
      return z.NEVER;
    }
    return p;
  });

const flag = z.string().optional().transform((v) => v === 'on' || v === 'true' || v === '1');

export const profileInputSchema = z.object({
  name: z.string().trim().min(1, 'Give this profile a name').max(60, 'Keep the name under 60 characters'),
  brokerageDelPct: pct(1, 'Delivery brokerage'),
  brokerageIntraPct: pct(1, 'Intraday brokerage'),
  brokerageIntraCap: rupeesField(1000, 'Intraday brokerage cap'),
  sttDeliveryPct: pct(1, 'STT delivery'),
  sttIntradaySellPct: pct(1, 'STT intraday (sell)'),
  exchTxnNsePct: pct(0.1, 'NSE transaction charge'),
  exchTxnBsePct: pct(0.1, 'BSE transaction charge'),
  ipftNsePct: pct(0.01, 'NSE IPFT'),
  sebiFeePct: pct(0.01, 'SEBI fee'),
  stampDelBuyPct: pct(0.1, 'Stamp duty delivery (buy)'),
  stampIntraBuyPct: pct(0.1, 'Stamp duty intraday (buy)'),
  gstPct: z.string().transform((raw, ctx) => {
    const n = Number(raw.trim());
    if (!Number.isFinite(n) || n < 0 || n > 50) {
      ctx.addIssue({ code: 'custom', message: 'GST: a percentage between 0 and 50' });
      return z.NEVER;
    }
    return n;
  }),
  dpCharge: rupeesField(500, 'DP charge'),
  dpGstApplies: flag,
  dpEnabled: flag,
  slippagePct: pct(1, 'Slippage'),
});

export type ProfileInput = z.infer<typeof profileInputSchema>;

export const PROFILE_FIELDS = [
  'name', 'brokerageDelPct', 'brokerageIntraPct', 'brokerageIntraCap', 'sttDeliveryPct', 'sttIntradaySellPct', 'exchTxnNsePct', 'exchTxnBsePct', 'ipftNsePct', 'sebiFeePct',
  'stampDelBuyPct', 'stampIntraBuyPct', 'gstPct', 'dpCharge', 'dpGstApplies', 'dpEnabled', 'slippagePct',
] as const;

export interface ParsedProfileInput {
  data?: ProfileInput;
  errors?: Record<string, string>;
  values: Record<string, string>;
}

export function parseProfileInput(formData: FormData): ParsedProfileInput {
  const values: Record<string, string> = {};
  for (const f of PROFILE_FIELDS) values[f] = String(formData.get(f) ?? '');
  const result = profileInputSchema.safeParse(values);
  if (result.success) return { data: result.data, values };
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) errors[String(issue.path[0] ?? 'form')] ??= issue.message;
  return { errors, values };
}

/** The engine's view of a parsed form; `profileVersion` is assigned by the database. */
export function ratesFromInput(input: ProfileInput, profileVersion: number): ChargeRates {
  return {
    brokerageDelBps: input.brokerageDelPct,
    brokerageIntraBps: input.brokerageIntraPct,
    brokerageIntraCapPaise: input.brokerageIntraCap,
    sttDeliveryBps: input.sttDeliveryPct,
    sttIntradaySellBps: input.sttIntradaySellPct,
    exchTxnNseBps: input.exchTxnNsePct,
    exchTxnBseBps: input.exchTxnBsePct,
    ipftNseBps: input.ipftNsePct,
    sebiFeeBps: input.sebiFeePct,
    stampDelBuyBps: input.stampDelBuyPct,
    stampIntraBuyBps: input.stampIntraBuyPct,
    gstPct: input.gstPct,
    dpChargePaise: input.dpCharge,
    dpGstApplies: input.dpGstApplies,
    dpEnabled: input.dpEnabled,
    slippageBps: input.slippagePct,
    profileVersion,
  };
}

/** The form's initial values from the active rates — percentages and rupees as text. */
export function inputValuesFromRates(rates: ChargeRates, name: string): Record<string, string> {
  const rs = toRupeeString;
  return {
    name,
    brokerageDelPct: bpsToPctText(rates.brokerageDelBps),
    brokerageIntraPct: bpsToPctText(rates.brokerageIntraBps),
    brokerageIntraCap: rs(rates.brokerageIntraCapPaise),
    sttDeliveryPct: bpsToPctText(rates.sttDeliveryBps),
    sttIntradaySellPct: bpsToPctText(rates.sttIntradaySellBps),
    exchTxnNsePct: bpsToPctText(rates.exchTxnNseBps),
    exchTxnBsePct: bpsToPctText(rates.exchTxnBseBps),
    ipftNsePct: bpsToPctText(rates.ipftNseBps),
    sebiFeePct: bpsToPctText(rates.sebiFeeBps),
    stampDelBuyPct: bpsToPctText(rates.stampDelBuyBps),
    stampIntraBuyPct: bpsToPctText(rates.stampIntraBuyBps),
    gstPct: String(rates.gstPct),
    dpCharge: rs(rates.dpChargePaise),
    dpGstApplies: rates.dpGstApplies ? 'on' : '',
    dpEnabled: rates.dpEnabled ? 'on' : '',
    slippagePct: bpsToPctText(rates.slippageBps),
  };
}
