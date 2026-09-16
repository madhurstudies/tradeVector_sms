/**
 * The trade history's filters (SPRINT week 4 Monday), parsed from URL search
 * params. Every field is optional; anything malformed is dropped rather than
 * rejected — a bad filter shows the unfiltered record, never an error page.
 * Dates are IST calendar days, inclusive, like a contract note.
 */

import type { Product, Side } from '@/lib/charges/types';
import { istDayStart } from '@/lib/time/ist';

export interface HistoryFilters {
  /** 'YYYY-MM-DD' IST, inclusive. */
  from: string | null;
  to: string | null;
  symbol: string | null;
  product: Product | null;
  side: Side | null;
  status: 'FILLED' | 'REJECTED' | null;
}

export const EMPTY_FILTERS: HistoryFilters = { from: null, to: null, symbol: null, product: null, side: null, status: null };

type Params = Record<string, string | string[] | undefined>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function one(params: Params, key: string): string {
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? '';
}

function day(raw: string): string | null {
  if (!DAY.test(raw)) return null;
  // Date.UTC rolls '2026-13-45' forward silently; a real day round-trips to itself.
  const [y, m, d] = raw.split('-').map(Number);
  const probe = new Date(Date.UTC(y!, m! - 1, d!));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m! - 1 && probe.getUTCDate() === d ? raw : null;
}

export function parseHistoryFilters(params: Params): HistoryFilters {
  const product = one(params, 'product');
  const side = one(params, 'side');
  const status = one(params, 'status');
  const symbol = one(params, 'symbol').toUpperCase().replace(/[^A-Z0-9&\-.]/g, '').slice(0, 20);
  let from = day(one(params, 'from'));
  let to = day(one(params, 'to'));
  if (from && to && from > to) [from, to] = [to, from];
  return {
    from,
    to,
    symbol: symbol || null,
    product: product === 'CNC' || product === 'MIS' ? product : null,
    side: side === 'BUY' || side === 'SELL' ? side : null,
    status: status === 'FILLED' || status === 'REJECTED' ? status : null,
  };
}

/** The UTC instants a `from`/`to` IST day pair covers: [start, end). */
export function filterWindow(f: HistoryFilters): { start: Date | null; end: Date | null } {
  return {
    start: f.from ? istDayStart(f.from) : null,
    end: f.to ? new Date(istDayStart(f.to).getTime() + 86_400_000) : null,
  };
}

export function hasFilters(f: HistoryFilters): boolean {
  return Object.values(f).some((v) => v !== null);
}

/** Back to a query string, for links that keep the current filter. */
export function filtersToSearch(f: HistoryFilters): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}
