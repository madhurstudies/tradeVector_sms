import { describe, expect, it } from 'vitest';

import { describeCorporateEvent, parseCorporateActionInput } from '@/lib/trading/corporate-action-input';

/** The manual corporate-action form (Settings → Corporate actions), parsed. */
function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

describe('parseCorporateActionInput', () => {
  it('a split in the exchange’s wording: 1:5, one share becomes five', () => {
    const r = parseCorporateActionInput(form({ instrumentId: '7', actionType: 'SPLIT', exDate: '2026-10-01', ratioFrom: '1', ratioTo: '5' }));
    expect(r.errors).toBeUndefined();
    expect(r.event).toEqual({ actionType: 'SPLIT', exDate: '2026-10-01', ratioFrom: 1, ratioTo: 5 });
    expect(r.data?.instrumentId).toBe(7);
  });

  it('a bonus 1:2 — one extra for every two held; a dividend in rupees per share, to the paisa', () => {
    expect(parseCorporateActionInput(form({ instrumentId: '7', actionType: 'BONUS', exDate: '2026-10-01', ratioFrom: '1', ratioTo: '2' })).event).toEqual({ actionType: 'BONUS', exDate: '2026-10-01', ratioFrom: 1, ratioTo: 2 });
    expect(parseCorporateActionInput(form({ instrumentId: '7', actionType: 'DIVIDEND', exDate: '2026-10-01', amount: '₹ 5.50' })).event).toEqual({ actionType: 'DIVIDEND', exDate: '2026-10-01', amountPaise: 550 });
  });

  it('refuses a split that does not multiply, a ratio that is not a whole number, a dividend without an amount', () => {
    expect(parseCorporateActionInput(form({ instrumentId: '7', actionType: 'SPLIT', exDate: '2026-10-01', ratioFrom: '5', ratioTo: '1' })).errors).toEqual({ ratioTo: 'A split turns one share into more than one: 1:5 means one becomes five' });
    expect(parseCorporateActionInput(form({ instrumentId: '7', actionType: 'BONUS', exDate: '2026-10-01', ratioFrom: '1.5', ratioTo: '2' })).errors).toEqual({ ratioFrom: 'Whole number, at least 1' });
    expect(parseCorporateActionInput(form({ instrumentId: '7', actionType: 'BONUS', exDate: '2026-10-01', ratioFrom: '1', ratioTo: '0' })).errors).toEqual({ ratioTo: 'Whole number, at least 1' });
    expect(parseCorporateActionInput(form({ instrumentId: '7', actionType: 'DIVIDEND', exDate: '2026-10-01', amount: '' })).errors).toEqual({ amount: 'Enter the dividend per share in rupees, e.g. 5.50' });
    expect(parseCorporateActionInput(form({ instrumentId: '7', actionType: 'DIVIDEND', exDate: '2026-10-01', amount: '-3' })).errors).toEqual({ amount: 'Enter the dividend per share in rupees, e.g. 5.50' });
  });

  it('refuses a bad scrip, type or ex-date, and echoes the values back', () => {
    const r = parseCorporateActionInput(form({ instrumentId: '', actionType: 'MERGER', exDate: '1/10/2026', ratioFrom: '1', ratioTo: '2' }));
    expect(r.errors?.instrumentId).toBeDefined();
    expect(r.errors?.actionType).toBe('Choose split, bonus or dividend');
    expect(r.errors?.exDate).toBe('Enter the ex-date as YYYY-MM-DD');
    expect(r.values.exDate).toBe('1/10/2026');
    expect(parseCorporateActionInput(form({ instrumentId: '7', actionType: 'SPLIT', exDate: '2026-02-30', ratioFrom: '1', ratioTo: '2' })).errors?.exDate).toBe('Not a real date');
  });
});

describe('describeCorporateEvent', () => {
  it('words each action the way the exchange does', () => {
    expect(describeCorporateEvent({ actionType: 'SPLIT', ratioFrom: 1, ratioTo: 5 })).toBe('Split 1:5 — one share becomes 5');
    expect(describeCorporateEvent({ actionType: 'BONUS', ratioFrom: 1, ratioTo: 2 })).toBe('Bonus 1:2 — 1 extra for every 2 held');
    expect(describeCorporateEvent({ actionType: 'DIVIDEND', amountPaise: 550 })).toBe('Dividend ₹5.50 per share');
    expect(describeCorporateEvent({ actionType: 'DIVIDEND', amountPaise: null })).toBe('Dividend — per share');
  });
});
