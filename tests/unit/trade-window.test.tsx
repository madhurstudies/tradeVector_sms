import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { TradeWindow, type TradeWindowProps } from '@/components/trade/trade-window';
import { ZERODHA_DEFAULTS } from '@/lib/charges/defaults';
import { paise, rupeesToPaise } from '@/lib/money';

/**
 * The window rendered once, server-side, with the Charter §13 mockup's
 * inputs. No browser: this checks that the numbers on screen are the
 * engine's numbers, and that the BUY button starts disabled.
 */
const NOW = new Date('2026-09-16T12:30:00+05:30');

function props(over: Partial<TradeWindowProps> = {}): TradeWindowProps {
  return {
    instrument: { id: 1, symbol: 'RELIANCE', exchange: 'NSE', companyName: 'Reliance Industries Ltd', cnc: true, mis: true, reason: null },
    quote: {
      symbol: 'RELIANCE',
      exchange: 'NSE',
      ltpPaise: paise(125_750),
      prevClosePaise: paise(125_225),
      dayOpenPaise: null,
      dayHighPaise: null,
      dayLowPaise: null,
      volume: null,
      quoteTime: new Date(NOW.getTime() - 15 * 60 * 1000),
      source: 'fixture',
    },
    rates: ZERODHA_DEFAULTS,
    cashPaise: rupeesToPaise(1_20_450),
    held: { CNC: 0, MIS: 0 },
    dpAlreadyChargedToday: false,
    acceptsOrders: true,
    sessionLabel: 'Market open',
    now: NOW,
    nextOpen: new Date('2026-09-17T09:15:00+05:30'),
    initialSide: 'BUY',
    action: async () => ({ ok: true }),
    onClose: () => {},
    ...over,
  };
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('TradeWindow (Charter §13)', () => {
  it('shows the delayed quote with its source time and age', () => {
    const t = text(renderToStaticMarkup(<TradeWindow {...props()} />));
    expect(t).toContain('₹1,257.50');
    expect(t).toContain('DELAYED');
    expect(t).toContain('quoted 12:15:00 IST · 15 min ago');
    expect(t).toContain('+₹5.25 (+0.42%)'); // vs prev close 1,252.25
  });

  it('starts at qty 1 with the engine’s numbers, and BUY disabled until there is a thesis', () => {
    const html = renderToStaticMarkup(<TradeWindow {...props()} />);
    const t = text(html);
    expect(t).toContain('Fill price (LTP + 5 bps, on the tick)');
    expect(t).toContain('₹1,258.15');
    expect(t).toContain('TOTAL DEBIT');
    expect(t).toContain('Break-even price');
    expect(t).toMatch(/Thesis needs 10 characters/);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
    // Charges are expanded by default the first time.
    expect(t).toContain('Brokerage');
    expect(t).toContain('Exchange txn + IPFT');
    expect(t).toContain('Stamp duty');
  });

  it('outside 09:15–15:30 it queues for the next open instead of refusing, still previewing', () => {
    const html = renderToStaticMarkup(<TradeWindow {...props({ acceptsOrders: false, sessionLabel: 'Market closed' })} />);
    const t = text(html);
    expect(t).toContain('Market closed — queues for the open.');
    expect(t).toContain('Fills at the opening price on 17 Sep 2026, 09:15 IST');
    expect(t).toContain('₹1,258.15'); // the estimate still computes
    expect(t).toContain('Thesis needs 10 characters'); // the footer still asks for the journal first
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled[^>]*>QUEUE BUY<\/button>/); // thesis still required
    expect(t).not.toContain('orders 09:15–15:30 IST');
  });

  it('shows the modelled bid / ask with the side this order takes marked, and the ? to the explainer', () => {
    const html = renderToStaticMarkup(<TradeWindow {...props()} />);
    const t = text(html);
    expect(t).toContain('Bid / Ask (modelled)');
    expect(t).toContain('₹1,256.85 / ₹1,258.15 · spread ₹1.30');
    expect(html).toContain('href="/help/bid-ask"');
    // BUY takes the ask: it is the one underlined.
    expect(html).toMatch(/<span class="[^"]*text-sell[^"]*underline[^"]*"[^>]*>₹1,258.15<\/span>/);
    const sell = renderToStaticMarkup(<TradeWindow {...props({ initialSide: 'SELL', held: { CNC: 50, MIS: 0 } })} />);
    expect(sell).toMatch(/<span class="[^"]*text-buy[^"]*underline[^"]*"[^>]*>₹1,256.85<\/span>/);
  });

  it('on the sell side shows what you hold and the DP line', () => {
    const t = text(renderToStaticMarkup(<TradeWindow {...props({ initialSide: 'SELL', held: { CNC: 50, MIS: 0 } })} />));
    expect(t).toContain('you hold 50 (CNC)');
    expect(t).toContain('DP charge (per scrip per day)');
    expect(t).toContain('₹15.34');
    expect(t).toContain('NET CREDIT');
    expect(t).toContain('₹1,256.85'); // sell fill, rounded down
  });

  it('says a sell already charged DP today carries none', () => {
    const t = text(renderToStaticMarkup(<TradeWindow {...props({ initialSide: 'SELL', held: { CNC: 50, MIS: 0 }, dpAlreadyChargedToday: true })} />));
    expect(t).toContain('DP charge (already paid today)');
    expect(t).not.toContain('₹15.34');
  });

  it('greys MIS out on a trade-for-trade scrip with the broker’s reason', () => {
    const html = renderToStaticMarkup(<TradeWindow {...props({ instrument: { id: 2, symbol: 'XYZ', exchange: 'NSE', companyName: 'X', cnc: true, mis: false, reason: 'BE series is trade-for-trade: delivery only' } })} />);
    expect(html).toMatch(/aria-checked="false"[^>]*disabled[^>]*title="BE series is trade-for-trade: delivery only"|title="BE series is trade-for-trade: delivery only"[^>]*disabled/);
  });

  it('opened from a position row, it is a prefilled close with the exit-side journal', () => {
    const html = renderToStaticMarkup(<TradeWindow {...props({ initialSide: 'SELL', initialProduct: 'MIS', initialQuantity: 100, held: { CNC: 0, MIS: 100 } })} />);
    const t = text(html);
    expect(html).toMatch(/name="quantity"[^>]*value="100"|value="100"[^>]*name="quantity"/);
    expect(html).toMatch(/name="product" value="MIS"/);
    expect(t).toContain('Exit reason');
    expect(t).toContain('Feeling now');
    expect(t).toContain('Mistakes, if any');
    expect(t).toContain('moved sl');
    expect(t).toContain('Lesson (optional)');
    expect(t).not.toContain('Setup');
    expect(t).toContain('Brokerage (0.03%, max ₹20)');
    expect(t).toContain('STT (0.025%, sell)');
  });

  it('with no quote, says so and cannot submit', () => {
    const html = renderToStaticMarkup(<TradeWindow {...props({ quote: null })} />);
    expect(text(html)).toContain('No price available for RELIANCE');
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });
});
