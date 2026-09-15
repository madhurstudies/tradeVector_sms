import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ZERODHA_DEFAULTS } from '@/lib/charges/defaults';
import { bpsToPctText, checkCalculatorSource, checkChargesPage } from '@/lib/charges/published-rates';
import { NSE_HOLIDAYS_2026 } from '@/lib/market/holidays-2026';
import { diffHolidays, parseHolidayCalendar } from '@/lib/market/published-holidays';

/**
 * The weekly rates-watch job compares our defaults with what Zerodha and the
 * exchange calendar publish. These fixtures are excerpts of the real pages
 * as fetched on 15 Sep 2026, so: (a) the checks pass against reality today,
 * (b) a changed rate is reported by name, (c) a redesigned page is reported
 * as unreadable rather than passing silently.
 */
const fixture = (name: string) => readFileSync(join(process.cwd(), 'tests/fixtures/zerodha', name), 'utf8');
const chargesHtml = fixture('charges-equity-excerpt.html');
const calculatorJs = fixture('brokerage-excerpt.js');
const holidayHtml = fixture('holiday-calendar-2026-excerpt.html');

describe('bpsToPctText', () => {
  it('prints rates the way the page does, without float noise', () => {
    expect(bpsToPctText(3)).toBe('0.03');
    expect(bpsToPctText(2.5)).toBe('0.025');
    expect(bpsToPctText(0.307)).toBe('0.00307');
    expect(bpsToPctText(0.375)).toBe('0.00375');
  });
});

describe('zerodha.com/charges (equity)', () => {
  it('agrees with ZERODHA_DEFAULTS on every line', () => {
    const report = checkChargesPage(chargesHtml, ZERODHA_DEFAULTS);
    expect(report.checked).toBe(11);
    expect(report.drifts).toEqual([]);
  });

  it('names the rate that moved and quotes the page', () => {
    const report = checkChargesPage(chargesHtml, { ...ZERODHA_DEFAULTS, sttDeliveryBps: 12.5 });
    expect(report.drifts.map((d) => d.item)).toEqual(['STT delivery']);
    expect(report.drifts[0]!.expected).toBe('0.125% on buy & sell');
    expect(report.drifts[0]!.observed).toBe('STT/CTT 0.1% on buy & sell');
  });

  it('treats the NSE line as transaction charge + IPFT, so a change in either shows', () => {
    const report = checkChargesPage(chargesHtml, { ...ZERODHA_DEFAULTS, ipftNseBps: 0 });
    expect(report.drifts.map((d) => d.item)).toEqual(['exchange txn NSE (incl. IPFT)']);
    expect(report.drifts[0]!.expected).toBe('NSE: 0.00297%');
    expect(report.drifts[0]!.observed).toBe('NSE: 0.00307%');
  });

  it('reports a redesigned page as unreadable on every check, never as a pass', () => {
    const report = checkChargesPage('<html><body>Pricing coming soon</body></html>', ZERODHA_DEFAULTS);
    expect(report.drifts).toHaveLength(11);
    for (const d of report.drifts) expect(d.observed).toMatch(/not found/);
  });
});

describe('zerodha.com/static/js/brokerage.js', () => {
  it('agrees with ZERODHA_DEFAULTS, including the rupee rounding of STT and stamp duty', () => {
    const report = checkCalculatorSource(calculatorJs, ZERODHA_DEFAULTS);
    expect(report.checked).toBe(11);
    expect(report.drifts).toEqual([]);
  });

  it('ignores whitespace-only reformatting', () => {
    const reformatted = calculatorJs.replace(/\n/g, '\n  ').replace(/\*/g, ' * ');
    expect(checkCalculatorSource(reformatted, ZERODHA_DEFAULTS).drifts).toEqual([]);
  });

  it('catches a dropped Math.round on STT', () => {
    const noRound = calculatorJs.replace('var stt_total = Math.round(parseFloat(parseFloat(sp * qty * 0.00025).toFixed(2)));', 'var stt_total = parseFloat(parseFloat(sp * qty * 0.00025).toFixed(2));');
    expect(noRound).not.toBe(calculatorJs);
    const report = checkCalculatorSource(noRound, ZERODHA_DEFAULTS);
    expect(report.drifts.map((d) => d.item)).toEqual(['STT intraday (sell, to the rupee)']);
  });

  it('catches a changed brokerage cap', () => {
    const report = checkCalculatorSource(calculatorJs, { ...ZERODHA_DEFAULTS, brokerageIntraCapPaise: 2500 as never });
    expect(report.drifts.map((d) => d.item)).toEqual(['brokerage intraday cap']);
    expect(report.drifts[0]!.observed).toBe('>20)?20:');
  });
});

describe('exchange holiday calendar', () => {
  it('parses the published 2026 trading holidays and they equal our file', () => {
    const published = parseHolidayCalendar(holidayHtml, 2026);
    expect(published).toHaveLength(16);
    expect(published.map((h) => h.date)).toEqual(NSE_HOLIDAYS_2026.map((h) => h.date));
    expect(diffHolidays(published, NSE_HOLIDAYS_2026)).toEqual({ missing: [], extra: [] });
  });

  it('reports a date we lack and a date we invented', () => {
    const published = parseHolidayCalendar(holidayHtml, 2026);
    const ours = [...NSE_HOLIDAYS_2026.filter((h) => h.date !== '2026-06-26'), { date: '2026-08-26', description: 'Ganesh Chaturthi (wrong day)' }];
    const diff = diffHolidays(published, ours);
    expect(diff.missing.map((h) => h.date)).toEqual(['2026-06-26']);
    expect(diff.extra.map((h) => h.date)).toEqual(['2026-08-26']);
  });

  it('ignores rows for other years and the weekend table', () => {
    expect(parseHolidayCalendar(holidayHtml, 2027)).toEqual([]);
    expect(parseHolidayCalendar('<table><tr><td>Sunday</td><td>08 Nov 2026</td><td>Diwali</td></tr></table>', 2026)).toEqual([]);
  });
});
