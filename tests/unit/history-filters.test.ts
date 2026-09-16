import { describe, expect, it } from 'vitest';

import { EMPTY_FILTERS, filterWindow, filtersToSearch, hasFilters, parseHistoryFilters } from '@/lib/trading/history-filters';

describe('parseHistoryFilters', () => {
  it('reads every field and normalises the symbol', () => {
    expect(parseHistoryFilters({ from: '2026-09-01', to: '2026-09-16', symbol: ' reliance ', product: 'CNC', side: 'SELL', status: 'FILLED' })).toEqual({
      from: '2026-09-01',
      to: '2026-09-16',
      symbol: 'RELIANCE',
      product: 'CNC',
      side: 'SELL',
      status: 'FILLED',
    });
  });

  it('drops anything malformed instead of failing', () => {
    expect(parseHistoryFilters({ from: '16/09/2026', to: '2026-13-45', product: 'NRML', side: 'SHORT', status: 'OPEN', symbol: '!!!' })).toEqual(EMPTY_FILTERS);
    expect(parseHistoryFilters({ symbol: '<script>alert(1)</script>' }).symbol).toBe('SCRIPTALERT1SCRIPT'); // letters only survive
    expect(parseHistoryFilters({})).toEqual(EMPTY_FILTERS);
    expect(parseHistoryFilters({ symbol: ['TCS', 'INFY'] }).symbol).toBe('TCS'); // first of a repeated param
  });

  it('swaps a reversed date range', () => {
    expect(parseHistoryFilters({ from: '2026-09-16', to: '2026-09-01' })).toMatchObject({ from: '2026-09-01', to: '2026-09-16' });
  });

  it('keeps M&M and BSE scrip codes', () => {
    expect(parseHistoryFilters({ symbol: 'm&m' }).symbol).toBe('M&M');
    expect(parseHistoryFilters({ symbol: '500325' }).symbol).toBe('500325');
  });
});

describe('filterWindow', () => {
  it('covers IST days inclusively as UTC instants', () => {
    const w = filterWindow({ ...EMPTY_FILTERS, from: '2026-09-16', to: '2026-09-16' });
    expect(w.start?.toISOString()).toBe('2026-09-15T18:30:00.000Z');
    expect(w.end?.toISOString()).toBe('2026-09-16T18:30:00.000Z');
    expect(filterWindow(EMPTY_FILTERS)).toEqual({ start: null, end: null });
  });
});

describe('hasFilters / filtersToSearch', () => {
  it('round-trips through a query string', () => {
    const f = parseHistoryFilters({ symbol: 'TCS', status: 'REJECTED' });
    expect(hasFilters(f)).toBe(true);
    expect(hasFilters(EMPTY_FILTERS)).toBe(false);
    expect(filtersToSearch(f)).toBe('?symbol=TCS&status=REJECTED');
    expect(filtersToSearch(EMPTY_FILTERS)).toBe('');
  });
});
