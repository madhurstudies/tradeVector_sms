/**
 * The instrument master: turning the exchanges' public symbol lists into
 * `instruments` rows. Pure — text in, rows out. The fetch and the upsert
 * live in `scripts/jobs/sync-instruments.ts`.
 *
 * Sources (docs/legal.md):
 *   NSE  nsearchives.nseindia.com/content/equities/EQUITY_L.csv
 *        SYMBOL, NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE,
 *        MARKET LOT, ISIN NUMBER, FACE VALUE — one row per listed equity.
 *   BSE  api.bseindia.com/BseIndiaAPI/api/ListofScripData/w?…segment=Equity&status=Active
 *        JSON: SCRIP_CD (numeric code), scrip_id (ticker), Scrip_Name, GROUP,
 *        ISIN_NUMBER, FACE_VALUE, …
 *
 * Yahoo symbols: NSE `SYMBOL.NS`, BSE `SCRIPID.BO` (Yahoo uses the ticker,
 * not the numeric code, for the popular scrips; the code form also resolves).
 * `&` and `-` appear in tickers (M&M, BAJAJ-AUTO) and are URL-encoded only at
 * fetch time, never in the stored symbol.
 */

import type { Exchange } from '@/lib/charges/types';

export interface InstrumentRow {
  symbol: string;
  exchange: Exchange;
  yahooSymbol: string;
  isin: string | null;
  companyName: string;
  /** NSE series (EQ, BE, BZ) or BSE group (A, B, T, X, XT, Z, M, …). */
  series: string;
  lotSize: number;
}

// ── NSE ──────────────────────────────────────────────────────────────────

/** RFC-4180-enough CSV: quoted fields with commas, CRLF or LF line ends. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

/** Series NSE lists in EQUITY_L that we carry. SM/ST (SME platform) and others are skipped. */
const NSE_SERIES = new Set(['EQ', 'BE', 'BZ']);

export function parseNseEquityList(csv: string): InstrumentRow[] {
  const rows = parseCsv(csv);
  const header = rows[0]?.map((h) => h.trim().toUpperCase()) ?? [];
  const col = (name: string) => header.indexOf(name);
  const iSymbol = col('SYMBOL');
  const iName = col('NAME OF COMPANY');
  const iSeries = col('SERIES');
  const iLot = col('MARKET LOT');
  const iIsin = col('ISIN NUMBER');
  if (iSymbol < 0 || iName < 0 || iSeries < 0 || iIsin < 0) {
    throw new Error(`EQUITY_L.csv header not recognised: ${header.join(',')}`);
  }

  const out: InstrumentRow[] = [];
  for (const r of rows.slice(1)) {
    const symbol = (r[iSymbol] ?? '').trim();
    const series = (r[iSeries] ?? '').trim().toUpperCase();
    if (!symbol || !NSE_SERIES.has(series)) continue;
    const lot = Number((r[iLot] ?? '1').trim()) || 1;
    out.push({
      symbol,
      exchange: 'NSE',
      yahooSymbol: `${symbol}.NS`,
      isin: (r[iIsin] ?? '').trim() || null,
      companyName: (r[iName] ?? '').trim(),
      series,
      lotSize: lot,
    });
  }
  return out;
}

// ── BSE ──────────────────────────────────────────────────────────────────

interface BseScrip {
  SCRIP_CD: string;
  scrip_id: string;
  Scrip_Name: string;
  GROUP: string;
  ISIN_NUMBER: string | null;
  Status?: string;
  Segment?: string;
}

export function parseBseScripList(json: string): InstrumentRow[] {
  const data = JSON.parse(json) as unknown;
  if (!Array.isArray(data)) throw new Error('BSE scrip list is not an array');

  const out: InstrumentRow[] = [];
  for (const raw of data as BseScrip[]) {
    const ticker = (raw.scrip_id ?? '').trim();
    const code = (raw.SCRIP_CD ?? '').trim();
    if (!ticker || !code) continue;
    if (raw.Status && raw.Status !== 'Active') continue;
    out.push({
      symbol: ticker,
      exchange: 'BSE',
      yahooSymbol: `${ticker}.BO`,
      isin: (raw.ISIN_NUMBER ?? '').trim() || null,
      companyName: (raw.Scrip_Name ?? '').trim() || ticker,
      series: (raw.GROUP ?? '').trim().toUpperCase(),
      lotSize: 1,
    });
  }
  return out;
}

// ── Tradeability (docs/DECISIONS.md, 15 Sep 2026, decisions 2 and 4) ────

export interface Tradeability {
  cnc: boolean;
  mis: boolean;
  /** The broker's wording, shown when an order type is refused. */
  reason: string | null;
}

/** BSE groups charged at ₹375/crore (zerodha.com/charges); everything else is out of scope for v0.1. */
const BSE_NORMAL_GROUPS = new Set(['A', 'B', 'E', 'F', 'FC', 'G', 'GC', 'W']);
const BSE_T2T_GROUPS = new Set(['T']);

export function tradeability(exchange: Exchange, series: string): Tradeability {
  const s = series.toUpperCase();
  if (exchange === 'NSE') {
    if (s === 'EQ') return { cnc: true, mis: true, reason: null };
    if (s === 'BE' || s === 'BZ') {
      return { cnc: true, mis: false, reason: `${s} series is trade-for-trade: delivery (CNC) only, no intraday.` };
    }
    return { cnc: false, mis: false, reason: `NSE series ${s} is not supported.` };
  }
  if (BSE_NORMAL_GROUPS.has(s)) return { cnc: true, mis: true, reason: null };
  if (BSE_T2T_GROUPS.has(s)) {
    return { cnc: true, mis: false, reason: `BSE group ${s} is trade-for-trade: delivery (CNC) only, no intraday.` };
  }
  return {
    cnc: false,
    mis: false,
    reason: `BSE group ${s} is not tradeable here (exchange charges differ from the ₹375/crore groups; see docs/DECISIONS.md).`,
  };
}

/** Yahoo's symbol form, URL-encoded once, at fetch time. */
export function encodeYahooSymbol(yahooSymbol: string): string {
  return encodeURIComponent(yahooSymbol);
}
