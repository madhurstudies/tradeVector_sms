import { describe, expect, it } from 'vitest';

import { SETUP_TAGS } from '@/lib/trading/order-input';
import { SETUP_GUIDE } from '@/lib/trading/setup-guide';

describe('SETUP_GUIDE', () => {
  it('has an entry for every setup tag and nothing else', () => {
    expect(Object.keys(SETUP_GUIDE).sort()).toEqual([...SETUP_TAGS].sort());
  });

  it.each(SETUP_TAGS)('%s reads as a full explanation, not a placeholder', (tag) => {
    const entry = SETUP_GUIDE[tag];
    expect(entry.name.toLowerCase()).toBe(tag);
    expect(entry.name[0]).toBe(entry.name[0]?.toUpperCase());
    // Three real paragraphs: what it is, where the plan goes, what goes wrong.
    expect(entry.what.length).toBeGreaterThan(80);
    expect(entry.plan.length).toBeGreaterThan(80);
    expect(entry.watchOut.length).toBeGreaterThan(80);
    for (const text of [entry.what, entry.plan, entry.watchOut]) {
      expect(text.trim()).toBe(text);
      expect(text).toMatch(/[.!?]$/);
      expect(text).not.toMatch(/TODO|lorem/i);
    }
  });
});
