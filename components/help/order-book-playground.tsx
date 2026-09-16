'use client';

import { useState } from 'react';

import { cx } from '@/components/ui/primitives';
import { formatPaise } from '@/lib/money';
import { DEMO_BOOK, DEMO_QUANTITIES, spreadOf, walkBook, type BookLevel, type WalkResult } from '@/lib/trading/order-book-demo';

/**
 * The order book you can poke. Hover a level to read it as a sentence; press
 * a button to send a market order through it and watch which levels it eats.
 * The numbers are invented (see `order-book-demo.ts`); the mechanics are real.
 */
export function OrderBookPlayground() {
  const [result, setResult] = useState<WalkResult | null>(null);
  const [hover, setHover] = useState<{ side: 'BID' | 'ASK'; level: BookLevel } | null>(null);
  const { spreadPaise, bestBidPaise, bestAskPaise } = spreadOf(DEMO_BOOK);

  const takenAt = (side: 'BID' | 'ASK', level: BookLevel): number => {
    if (!result) return 0;
    if ((result.side === 'BUY') !== (side === 'ASK')) return 0;
    return result.taken.find((t) => t.level.pricePaise === level.pricePaise)?.quantity ?? 0;
  };

  const explain = (side: 'BID' | 'ASK', level: BookLevel): string =>
    side === 'BID'
      ? `${level.orders} buyer${level.orders === 1 ? '' : 's'} want ${level.quantity.toLocaleString('en-IN')} shares in total and will pay up to ${formatPaise(level.pricePaise)} each. A market sell of yours hits these first.`
      : `${level.orders} seller${level.orders === 1 ? '' : 's'} are offering ${level.quantity.toLocaleString('en-IN')} shares in total and will take no less than ${formatPaise(level.pricePaise)} each. A market buy of yours lifts these first.`;

  const maxQty = Math.max(...DEMO_BOOK.asks.map((l) => l.quantity), ...DEMO_BOOK.bids.map((l) => l.quantity));

  const Level = ({ side, level }: { side: 'BID' | 'ASK'; level: BookLevel }) => {
    const taken = takenAt(side, level);
    const isHover = hover?.side === side && hover.level.pricePaise === level.pricePaise;
    const tone = side === 'BID' ? 'buy' : 'sell';
    return (
      <button
        type="button"
        onMouseEnter={() => setHover({ side, level })}
        onMouseLeave={() => setHover(null)}
        onFocus={() => setHover({ side, level })}
        onBlur={() => setHover(null)}
        aria-label={explain(side, level)}
        className={cx(
          'relative grid w-full grid-cols-[4.5rem_1fr_3rem] items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-[transform,background-color] duration-150',
          'hover:-translate-y-px hover:bg-bg-inset focus-visible:bg-bg-inset focus-visible:outline-none',
          isHover && 'bg-bg-inset',
          taken > 0 && (side === 'BID' ? 'ring-1 ring-buy/60' : 'ring-1 ring-sell/60'),
        )}
      >
        <span className={cx('tnum font-semibold', side === 'BID' ? 'text-buy' : 'text-sell')}>{formatPaise(level.pricePaise)}</span>
        <span className="relative h-4 overflow-hidden rounded-sm bg-bg">
          <span
            className={cx('absolute inset-y-0 left-0 rounded-sm opacity-30 transition-[width] duration-300', side === 'BID' ? 'bg-buy' : 'bg-sell')}
            style={{ width: `${Math.round((level.quantity / maxQty) * 100)}%` }}
          />
          {taken > 0 ? (
            <span
              className={cx('absolute inset-y-0 left-0 rounded-sm opacity-60 transition-[width] duration-500', side === 'BID' ? 'bg-buy' : 'bg-sell')}
              style={{ width: `${Math.round((taken / maxQty) * 100)}%` }}
              aria-hidden
            />
          ) : null}
          <span className="tnum absolute inset-y-0 left-1.5 z-10 flex items-center text-[10px] font-medium text-fg">{level.quantity.toLocaleString('en-IN')}</span>
        </span>
        <span className={cx('tnum text-right text-[10px] text-muted', taken > 0 && 'invisible')}>{level.orders} ord</span>
        {taken > 0 ? <span className={cx('absolute right-1 top-1/2 -translate-y-1/2 rounded-full px-1.5 text-[9px] font-semibold text-white', side === 'BID' ? 'bg-buy' : 'bg-sell')}>−{taken.toLocaleString('en-IN')}</span> : null}
        <span className="sr-only">{tone}</span>
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-4" data-testid="order-book-playground">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-sm border border-buy/30 p-2">
          <div className="flex items-baseline justify-between px-2 text-[11px] uppercase tracking-wide">
            <span className="font-semibold text-buy">Bids · buyers waiting</span>
            <span className="text-muted">price · shares · orders</span>
          </div>
          {DEMO_BOOK.bids.map((l) => (
            <Level key={l.pricePaise} side="BID" level={l} />
          ))}
        </div>
        <div className="flex flex-col gap-1 rounded-sm border border-sell/30 p-2">
          <div className="flex items-baseline justify-between px-2 text-[11px] uppercase tracking-wide">
            <span className="font-semibold text-sell">Asks · sellers waiting</span>
            <span className="text-muted">price · shares · orders</span>
          </div>
          {DEMO_BOOK.asks.map((l) => (
            <Level key={l.pricePaise} side="ASK" level={l} />
          ))}
        </div>
      </div>

      <p className="min-h-[2.5rem] rounded-sm border border-line bg-bg px-3 py-2 text-xs leading-relaxed" aria-live="polite">
        {hover ? (
          explain(hover.side, hover.level)
        ) : (
          <>
            Best bid <span className="tnum font-semibold text-buy">{formatPaise(bestBidPaise)}</span>, best ask <span className="tnum font-semibold text-sell">{formatPaise(bestAskPaise)}</span>, so the spread is{' '}
            <span className="tnum font-semibold">{formatPaise(spreadPaise)}</span> — one tick. The last trade was at <span className="tnum font-semibold">{formatPaise(DEMO_BOOK.ltpPaise)}</span>. Hover any row to read it in words.
          </>
        )}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {DEMO_QUANTITIES.map((q) => (
          <button
            key={`buy-${q}`}
            type="button"
            onClick={() => setResult(walkBook(DEMO_BOOK, 'BUY', q))}
            className="h-8 rounded-sm bg-buy px-3 text-xs font-semibold text-white transition-[opacity,transform] hover:opacity-90 active:scale-[0.98]"
          >
            Buy {q.toLocaleString('en-IN')} at market
          </button>
        ))}
        {DEMO_QUANTITIES.map((q) => (
          <button
            key={`sell-${q}`}
            type="button"
            onClick={() => setResult(walkBook(DEMO_BOOK, 'SELL', q))}
            className="h-8 rounded-sm bg-sell px-3 text-xs font-semibold text-white transition-[opacity,transform] hover:opacity-90 active:scale-[0.98]"
          >
            Sell {q.toLocaleString('en-IN')} at market
          </button>
        ))}
        {result ? (
          <button type="button" onClick={() => setResult(null)} className="h-8 rounded-sm border border-line px-3 text-xs text-muted hover:text-fg">
            Reset
          </button>
        ) : null}
      </div>

      {result ? (
        <div className={cx('rounded-sm border px-3 py-2 text-xs leading-relaxed', result.side === 'BUY' ? 'border-sell/40' : 'border-buy/40')} role="status" data-testid="walk-result">
          <p>{result.sentence}</p>
          <p className="mt-1 text-muted">
            The highlighted rows are the ones your order used up. Notice you never got the last traded price: a buy pays what sellers ask, a sell gets what buyers bid, and a big order has to reach deeper into the book for the rest.
          </p>
        </div>
      ) : null}
    </div>
  );
}
