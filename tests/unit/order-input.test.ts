import { describe, expect, it } from 'vitest';

import { paise } from '@/lib/money';
import { checkLimit, checkPlan, parseOrderInput, riskReward } from '@/lib/trading/order-input';

function form(fields: Record<string, string>, mistakes: string[] = []): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  for (const m of mistakes) fd.append('mistakes', m);
  return fd;
}

const GOOD = {
  instrumentId: '7',
  side: 'BUY',
  product: 'CNC',
  quantity: '50',
  thesis: 'Breakout above 1250 resistance on volume',
  setupTag: 'breakout',
  conviction: '4',
  emotionPre: 'calm',
  plannedSl: '1,230',
  plannedTarget: '1310.00',
};

describe('parseOrderInput', () => {
  it('parses the mockup order, with rupee fields in paise', () => {
    const r = parseOrderInput(form(GOOD));
    expect(r.errors).toBeUndefined();
    expect(r.data).toEqual({
      instrumentId: 7,
      side: 'BUY',
      product: 'CNC',
      orderType: 'MARKET', // blank on the form → market
      limitPrice: null,
      quantity: 50,
      thesis: 'Breakout above 1250 resistance on volume',
      setupTag: 'breakout',
      conviction: 4,
      emotionPre: 'calm',
      plannedSl: 123_000,
      plannedTarget: 131_000,
      mistakes: [],
      lesson: null,
    });
  });

  it('collects exit-side mistakes (deduplicated) and a lesson', () => {
    const r = parseOrderInput(form({ ...GOOD, side: 'SELL', lesson: '  Wait for the close, not the wick.  ' }, ['moved_sl', 'early_exit', 'moved_sl', '']));
    expect(r.errors).toBeUndefined();
    expect(r.data?.mistakes).toEqual(['moved_sl', 'early_exit']);
    expect(r.data?.lesson).toBe('Wait for the close, not the wick.');
    expect(parseOrderInput(form(GOOD, ['yolo'])).errors?.mistakes).toBeDefined();
    expect(parseOrderInput(form({ ...GOOD, lesson: 'x'.repeat(501) })).errors?.lesson).toMatch(/under 500/);
  });

  it('treats blank optional fields as null, never as an error', () => {
    const r = parseOrderInput(form({ ...GOOD, setupTag: '', conviction: '', emotionPre: '', plannedSl: '', plannedTarget: '' }));
    expect(r.errors).toBeUndefined();
    expect(r.data).toMatchObject({ setupTag: null, conviction: null, emotionPre: null, plannedSl: null, plannedTarget: null });
  });

  it('requires a thesis of at least ten characters (decision 16)', () => {
    expect(parseOrderInput(form({ ...GOOD, thesis: '' })).errors?.thesis).toMatch(/at least 10/);
    expect(parseOrderInput(form({ ...GOOD, thesis: 'yolo' })).errors?.thesis).toMatch(/at least 10/);
    expect(parseOrderInput(form({ ...GOOD, thesis: '   spaces do not count   ' })).errors).toBeUndefined();
  });

  it('rejects fractional, zero, negative and absurd quantities', () => {
    for (const q of ['0', '-1', '2.5', '1000001', 'ten']) {
      expect(parseOrderInput(form({ ...GOOD, quantity: q })).errors?.quantity, q).toBeDefined();
    }
  });

  it('rejects unknown sides, products, tags and emotions', () => {
    expect(parseOrderInput(form({ ...GOOD, side: 'SHORT' })).errors?.side).toBeDefined();
    expect(parseOrderInput(form({ ...GOOD, product: 'NRML' })).errors?.product).toBeDefined();
    expect(parseOrderInput(form({ ...GOOD, setupTag: 'vibes' })).errors?.setupTag).toBeDefined();
    expect(parseOrderInput(form({ ...GOOD, emotionPre: 'euphoric' })).errors?.emotionPre).toBeDefined();
    expect(parseOrderInput(form({ ...GOOD, conviction: '6' })).errors?.conviction).toBeDefined();
  });

  it('rejects a stop or target that is not a price', () => {
    expect(parseOrderInput(form({ ...GOOD, plannedSl: 'abc' })).errors?.plannedSl).toBeDefined();
    expect(parseOrderInput(form({ ...GOOD, plannedTarget: '-5' })).errors?.plannedTarget).toBeDefined();
  });

  it('echoes the raw values back for the form', () => {
    const r = parseOrderInput(form({ ...GOOD, quantity: 'ten' }));
    expect(r.values.quantity).toBe('ten');
    expect(r.values.thesis).toBe(GOOD.thesis);
  });
});

describe('checkPlan', () => {
  const ltp = paise(125_750);
  it('accepts a long with the stop below and the target above', () => {
    expect(checkPlan('BUY', ltp, paise(123_000), paise(131_000))).toEqual({});
  });
  it('rejects a long whose stop is above or target below the price', () => {
    expect(checkPlan('BUY', ltp, paise(126_000), null).plannedSl).toMatch(/below/);
    expect(checkPlan('BUY', ltp, null, paise(125_000)).plannedTarget).toMatch(/above/);
    expect(checkPlan('BUY', ltp, ltp, ltp)).toEqual({ plannedSl: expect.any(String), plannedTarget: expect.any(String) });
  });
  it('flips for a short', () => {
    expect(checkPlan('SELL', ltp, paise(128_000), paise(120_000))).toEqual({});
    expect(checkPlan('SELL', ltp, paise(120_000), null).plannedSl).toMatch(/above/);
  });
  it('is silent when the plan is blank', () => {
    expect(checkPlan('BUY', ltp, null, null)).toEqual({});
  });
});

describe('riskReward', () => {
  it('reproduces the mockup: 1,257.50 entry, SL 1,230, target 1,310 → 1 : 1.91', () => {
    const rr = riskReward(paise(125_750), paise(123_000), paise(131_000));
    expect(rr?.riskPerSharePaise).toBe(2750);
    expect(rr?.rewardPerSharePaise).toBe(5250);
    expect(rr?.ratio).toBeCloseTo(1.909, 3);
  });
  it('has no ratio with only one leg, and nothing at all with none', () => {
    expect(riskReward(paise(125_750), paise(123_000), null)?.ratio).toBeNull();
    expect(riskReward(paise(125_750), null, null)).toBeNull();
  });
});

describe('limit orders', () => {
  it('parses a limit order and refuses one without a price or off the tick', () => {
    const ok = parseOrderInput(form({ ...GOOD, orderType: 'LIMIT', limitPrice: '1,250.05' }));
    expect(ok.data?.orderType).toBe('LIMIT');
    expect(ok.data?.limitPrice).toBe(125_005);
    expect(checkLimit('LIMIT', paise(125_005))).toBeNull();
    expect(checkLimit('LIMIT', null)).toMatch(/needs a limit price/);
    expect(checkLimit('LIMIT', paise(125_003))).toMatch(/multiple of ₹0.05/);
    expect(checkLimit('LIMIT', paise(18_003))).toBeNull(); // 1-paisa tick below ₹250
    expect(checkLimit('MARKET', null)).toBeNull();
    const bad = parseOrderInput(form({ ...GOOD, orderType: 'STOP' }));
    expect(bad.errors?.orderType).toMatch(/market or limit/);
  });
});
