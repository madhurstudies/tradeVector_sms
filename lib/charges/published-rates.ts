/**
 * Drift detection between OUR defaults and what the broker PUBLISHES.
 *
 * Charge rates are regulatory facts that change a few times a year — a budget
 * moves STT, an exchange circular moves transaction charges, SEBI moves its
 * fee. Nothing here changes a number automatically: a rate is snapshotted
 * onto every trade (Charter §4.3 rule 1), so a silent update would make
 * tomorrow's charges differ from today's without anyone deciding that. This
 * module only ANSWERS "does the public page still say what our defaults
 * say?"; the weekly `rates-watch` job fails loudly when it does not, and a
 * human bumps the profile version.
 *
 * Pure text → findings. No network. The job fetches; tests use fixtures.
 */

import { add, pctOf, toRupeeNumber, type Paise } from '@/lib/money';
import type { ChargeRates } from './types';

export interface DriftFinding {
  /** What was checked, e.g. "STT delivery". */
  item: string;
  /** What our defaults say the page should show. */
  expected: string;
  /** What the page shows, if it could be read; otherwise why not. */
  observed: string;
}

export interface DriftReport {
  source: string;
  checked: number;
  drifts: DriftFinding[];
}

/** bps → percent string the way the page prints it: 0.297 + 0.01 bps → "0.00307". */
export function bpsToPctText(bps: number): string {
  return Number((bps / 100).toPrecision(12)).toString();
}

function rupeesText(amount: Paise): string {
  return Number(toRupeeNumber(amount).toPrecision(12)).toString();
}

/** bps → rupees per crore, the page's other way of printing a rate: 1.5 bps → "1500". */
function perCroreText(bps: number): string {
  return Number((bps * 1000).toPrecision(12)).toString();
}

/** Tags out, entities in, whitespace collapsed — a page as a person reads it. */
export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface Check {
  item: string;
  expected: string;
  /** Finds the page's own phrasing for this item, to report what it says now. */
  observe: RegExp;
}

function run(source: string, text: string, checks: Check[]): DriftReport {
  const drifts: DriftFinding[] = [];
  for (const c of checks) {
    if (text.includes(c.expected)) continue;
    const m = text.match(c.observe);
    drifts.push({
      item: c.item,
      expected: c.expected,
      observed: m ? m[0] : 'not found — the page may have changed shape; read it by hand',
    });
  }
  return { source, checked: checks.length, drifts };
}

/**
 * zerodha.com/charges, Equity tab. Each check is the exact phrase the page
 * prints for a rate, derived from our defaults — so a rate change and a page
 * redesign both surface, and the message says which.
 */
export function checkChargesPage(html: string, r: ChargeRates): DriftReport {
  const text = htmlToText(html);
  const nseCombinedBps = (Math.round(r.exchTxnNseBps * 1000) + Math.round(r.ipftNseBps * 1000)) / 1000;
  const dpTotal = r.dpGstApplies ? add(r.dpChargePaise, pctOf(r.dpChargePaise, r.gstPct)) : r.dpChargePaise;

  return run('zerodha.com/charges (equity)', text, [
    {
      item: 'brokerage intraday',
      expected: `${bpsToPctText(r.brokerageIntraBps)}% or Rs. ${rupeesText(r.brokerageIntraCapPaise)}/executed order whichever is lower`,
      observe: /Brokerage[^.]{0,40}?(\d[\d.]*% or Rs\. ?\d+\/executed order[^F]{0,30})/,
    },
    { item: 'brokerage delivery', expected: r.brokerageDelBps === 0 ? 'Zero Brokerage' : `${bpsToPctText(r.brokerageDelBps)}%`, observe: /Brokerage (\S+ \S+)/ },
    { item: 'STT delivery', expected: `${bpsToPctText(r.sttDeliveryBps)}% on buy & sell`, observe: /STT\/CTT ([\d.]+% on buy & sell)/ },
    { item: 'STT intraday', expected: `${bpsToPctText(r.sttIntradaySellBps)}% on the sell side`, observe: /STT\/CTT [\d.]+% on buy & sell ([\d.]+% on the sell side)/ },
    { item: 'exchange txn NSE (incl. IPFT)', expected: `NSE: ${bpsToPctText(nseCombinedBps)}%`, observe: /NSE: [\d.]+%/ },
    { item: 'exchange txn BSE', expected: `BSE: ${bpsToPctText(r.exchTxnBseBps)}%`, observe: /BSE: [\d.]+%/ },
    { item: 'GST', expected: `${r.gstPct}% on (brokerage + SEBI charges + transaction charges)`, observe: /GST (\d+% on \([^)]*\))/ },
    { item: 'SEBI', expected: `₹${perCroreText(r.sebiFeeBps)} / crore`, observe: /SEBI charges (₹[\d.]+ \/ crore)/ },
    { item: 'stamp delivery', expected: `${bpsToPctText(r.stampDelBuyBps)}% or ₹${perCroreText(r.stampDelBuyBps)} / crore on buy side`, observe: /Stamp charges ([\d.]+% or ₹\d+ \/ crore on buy side)/ },
    { item: 'stamp intraday', expected: `${bpsToPctText(r.stampIntraBuyBps)}% or ₹${perCroreText(r.stampIntraBuyBps)} / crore on buy side`, observe: /Stamp charges [^\n]{0,60}? ([\d.]+% or ₹\d+ \/ crore on buy side)/ },
    { item: 'DP charge', expected: `₹${rupeesText(dpTotal)} per scrip`, observe: /₹[\d.]+ per scrip/ },
  ]);
}

/**
 * zerodha.com/static/js/brokerage.js — the arithmetic behind the calculator.
 * Whitespace is stripped first, so a reformat does not cry wolf; a changed
 * constant or a dropped Math.round does.
 */
export function checkCalculatorSource(js: string, r: ChargeRates): DriftReport {
  const code = js.replace(/\s+/g, '');
  const dec = (bps: number) => Number((bps / 10_000).toPrecision(12)).toString();

  return run('zerodha.com/static/js/brokerage.js', code, [
    { item: 'brokerage intraday rate', expected: `bp*qty*${dec(r.brokerageIntraBps)}`, observe: /bp\*qty\*[\d.]+/ },
    { item: 'brokerage intraday cap', expected: `>${rupeesText(r.brokerageIntraCapPaise)})?${rupeesText(r.brokerageIntraCapPaise)}:`, observe: />\d+\)\?\d+:/ },
    { item: 'STT intraday (sell, to the rupee)', expected: `stt_total=Math.round(parseFloat(parseFloat(sp*qty*${dec(r.sttIntradaySellBps)})`, observe: /stt_total=[^;]{0,80}/ },
    { item: 'STT delivery (to the rupee)', expected: `stt_total=Math.round(parseFloat(parseFloat(turnover*${dec(r.sttDeliveryBps)})`, observe: /stt_total=Math\.round\(parseFloat\(parseFloat\(turnover[^;]{0,40}/ },
    { item: 'exchange txn NSE', expected: `${dec(r.exchTxnNseBps)}*turnover`, observe: /0\.0000\d+\*turnover/ },
    { item: 'exchange txn BSE', expected: `${dec(r.exchTxnBseBps)}*turnover`, observe: /0\.0000\d+\*turnover\)\.toFixed\(2\)\);varnse_ipft/ },
    { item: 'IPFT NSE', expected: `nse_ipft=document.getElementsByClassName("intra_nse")[0].checked?parseFloat(parseFloat(${dec(r.ipftNseBps)}*turnover)`, observe: /nse_ipft=[^;]{0,120}/ },
    { item: 'SEBI', expected: `sebi_charges=parseFloat(parseFloat(turnover*${dec(r.sebiFeeBps)})`, observe: /sebi_charges=[^;]{0,60}/ },
    { item: 'GST', expected: `stax=parseFloat(parseFloat(${r.gstPct / 100}*(brokerage+exc_trans_charge+sebi_charges))`, observe: /stax=[^;]{0,90}/ },
    { item: 'stamp intraday (to the rupee)', expected: `stamp_charges=Math.round(parseFloat(parseFloat((bp*qty)*${dec(r.stampIntraBuyBps)})`, observe: /stamp_charges=Math\.round\(parseFloat\(parseFloat\(\(bp\*qty\)[^;]{0,40}/ },
    { item: 'stamp delivery (to the rupee)', expected: `stamp_charges=Math.round(parseFloat(parseFloat(bp*qty*${dec(r.stampDelBuyBps)})`, observe: /stamp_charges=Math\.round\(parseFloat\(parseFloat\(bp\*qty\*[^;]{0,40}/ },
  ]);
}
