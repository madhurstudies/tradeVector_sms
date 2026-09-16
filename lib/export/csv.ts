/**
 * CSV the way Google Sheets and Excel read it without a wizard (Charter §16):
 * RFC 4180 quoting, CRLF line ends, a UTF-8 BOM so ₹ and company names with
 * accents survive, money as plain "1258.15" so the column is a number, and
 * IST timestamps spelled out because a bare ISO-Z instant would be silently
 * shifted to the viewer's timezone.
 */

import { toRupeeString, type Paise } from '@/lib/money';
import { istParts } from '@/lib/time/ist';

export type Cell = string | number | boolean | null | undefined;

const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

export function csvEscape(value: Cell): string {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'string' ? value : String(value);
  // A leading = + - @ would be run as a formula by a spreadsheet; neutralise it.
  const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  const lines = [header, ...rows].map((r) => r.map(csvEscape).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function rupees(p: Paise | null | undefined): string {
  return p === null || p === undefined ? '' : toRupeeString(p);
}

/** 'YYYY-MM-DD HH:MM:SS' in IST. Sheets parses it as a datetime; the header says IST. */
export function istStamp(d: Date | null | undefined): string {
  if (!d) return '';
  const p = istParts(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

export function istDay(d: Date | null | undefined): string {
  return d ? istStamp(d).slice(0, 10) : '';
}
