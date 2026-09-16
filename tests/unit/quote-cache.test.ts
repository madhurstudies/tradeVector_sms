import { describe, expect, it } from 'vitest';

import { CACHE_TTL_CLOSED_MS, CACHE_TTL_OPEN_MS, isCacheFresh } from '@/lib/market/quotes';

describe('isCacheFresh', () => {
  const at = new Date('2026-09-16T05:00:00Z');
  const plus = (ms: number) => new Date(at.getTime() + ms);

  it('refreshes every minute while the market is live', () => {
    expect(isCacheFresh(at, plus(CACHE_TTL_OPEN_MS - 1), true)).toBe(true);
    expect(isCacheFresh(at, plus(CACHE_TTL_OPEN_MS), true)).toBe(false);
  });
  it('keeps the last price for hours once the market is closed', () => {
    expect(isCacheFresh(at, plus(5 * 60 * 60 * 1000), false)).toBe(true);
    expect(isCacheFresh(at, plus(CACHE_TTL_CLOSED_MS), false)).toBe(false);
  });
  it('does not refetch forever if a clock runs backwards', () => {
    expect(isCacheFresh(plus(1000), at, true)).toBe(true);
  });
});
