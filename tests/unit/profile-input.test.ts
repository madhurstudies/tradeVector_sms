import { describe, expect, it } from 'vitest';

import { ZERODHA_DEFAULTS } from '@/lib/charges/defaults';
import { bpsToPctText, inputValuesFromRates, parseProfileInput, pctTextToBps, ratesFromInput } from '@/lib/charges/profile-input';

describe('percent ↔ basis points, exactly', () => {
  it('shifts the decimal point instead of multiplying floats', () => {
    expect(pctTextToBps('0.1')).toBe(10);
    expect(pctTextToBps('0.025')).toBe(2.5);
    expect(pctTextToBps('0.00297')).toBe(0.297);
    expect(pctTextToBps('0.0001')).toBe(0.01);
    expect(pctTextToBps('0.015')).toBe(1.5);
    expect(pctTextToBps('0.003')).toBe(0.3);
    expect(pctTextToBps('0.03')).toBe(3);
    expect(pctTextToBps('0')).toBe(0);
    expect(pctTextToBps('1')).toBe(100);
    expect(pctTextToBps('12.5')).toBe(1250);
  });

  it('rejects anything that is not a plain non-negative decimal', () => {
    for (const bad of ['', '-1', '1e3', '0.1%', 'abc', '.5', '1.']) expect(pctTextToBps(bad), bad).toBeNull();
  });

  it('renders bps back as the percentage the broker publishes', () => {
    expect(bpsToPctText(10)).toBe('0.1');
    expect(bpsToPctText(2.5)).toBe('0.025');
    expect(bpsToPctText(0.297)).toBe('0.00297');
    expect(bpsToPctText(0.01)).toBe('0.0001');
    expect(bpsToPctText(0)).toBe('0');
    expect(bpsToPctText(100)).toBe('1');
    expect(bpsToPctText(1250)).toBe('12.5');
  });

  it('round-trips every default rate', () => {
    for (const bps of [0, 3, 10, 2.5, 0.297, 0.375, 0.01, 1.5, 0.3, 5]) {
      expect(pctTextToBps(bpsToPctText(bps)), String(bps)).toBe(bps);
    }
  });
});

const DEFAULT_FORM = inputValuesFromRates(ZERODHA_DEFAULTS, 'Zerodha defaults');

function form(over: Record<string, string> = {}): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...DEFAULT_FORM, ...over })) if (v !== '') fd.set(k, v);
  return fd;
}

describe('parseProfileInput', () => {
  it('the defaults, rendered to the form and parsed back, are the defaults', () => {
    expect(DEFAULT_FORM).toMatchObject({ sttDeliveryPct: '0.1', exchTxnNsePct: '0.00297', brokerageIntraCap: '20.00', dpCharge: '13.00', gstPct: '18', dpEnabled: 'on', slippagePct: '0.05' });
    const r = parseProfileInput(form());
    expect(r.errors).toBeUndefined();
    expect(ratesFromInput(r.data!, 1)).toEqual(ZERODHA_DEFAULTS);
  });

  it('unticked checkboxes are false', () => {
    const r = parseProfileInput(form({ dpEnabled: '', dpGstApplies: '' }));
    expect(r.data).toMatchObject({ dpEnabled: false, dpGstApplies: false });
  });

  it('reports each bad field once, by name, and echoes what was typed', () => {
    const r = parseProfileInput(form({ sttDeliveryPct: 'ten', gstPct: '99', dpCharge: '-5', exchTxnNsePct: '0.5', name: '' }));
    expect(r.data).toBeUndefined();
    expect(r.errors).toMatchObject({
      sttDeliveryPct: expect.stringMatching(/percentage/),
      gstPct: expect.stringMatching(/between 0 and 50/),
      dpCharge: expect.stringMatching(/rupees/),
      exchTxnNsePct: expect.stringMatching(/at most 0.1%/),
      name: 'Give this profile a name',
    });
    expect(r.values.sttDeliveryPct).toBe('ten');
  });
});
