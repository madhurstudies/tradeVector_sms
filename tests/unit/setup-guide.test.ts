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

describe('changelog', () => {
  it('has dated entries, newest first, every note a sentence', async () => {
    const { CHANGELOG } = await import('@/lib/changelog');
    expect(CHANGELOG.length).toBeGreaterThan(0);
    for (let i = 0; i < CHANGELOG.length; i++) {
      const e = CHANGELOG[i]!;
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.title.length).toBeGreaterThan(10);
      expect(e.notes.length).toBeGreaterThan(0);
      for (const n of e.notes) expect(n).toMatch(/\.$/);
      if (i > 0) expect(e.date < CHANGELOG[i - 1]!.date).toBe(true);
    }
  });
});
