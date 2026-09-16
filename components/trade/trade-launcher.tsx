'use client';

import { useState } from 'react';

import type { Side } from '@/lib/charges/types';
import { cx } from '@/components/ui/primitives';
import { TradeWindow, type TradeWindowProps } from './trade-window';

type Props = Omit<TradeWindowProps, 'initialSide' | 'onClose'> & {
  /** `row`: Kite's B / S pair. `close`: one button that opens a SELL for the position's quantity. */
  variant?: 'row' | 'close';
};

/** Kite's B / S buttons on a watchlist row, or the Close button on a position row. */
export function TradeLauncher({ variant = 'row', ...props }: Props) {
  const [side, setSide] = useState<Side | null>(null);
  const disabled = !props.instrument.cnc;

  if (variant === 'close') {
    return (
      <>
        <button
          type="button"
          onClick={() => setSide('SELL')}
          aria-label={`Close ${props.instrument.symbol} ${props.initialProduct ?? ''}`.trim()}
          className="h-7 rounded-sm border border-sell/60 px-2.5 text-xs font-medium text-sell hover:bg-sell hover:text-white"
        >
          {props.initialProduct === 'MIS' ? 'Close' : 'Sell'}
        </button>
        {side ? <TradeWindow {...props} initialSide={side} onClose={() => setSide(null)} /> : null}
      </>
    );
  }

  return (
    <>
      <div className="flex gap-1">
        {(['BUY', 'SELL'] as const).map((s) => (
          <button
            key={s}
            type="button"
            disabled={disabled}
            title={disabled ? props.instrument.reason ?? 'Not tradeable' : `${s} ${props.instrument.symbol}`}
            aria-label={`${s} ${props.instrument.symbol}`}
            onClick={() => setSide(s)}
            className={cx(
              'h-7 w-7 rounded-sm text-xs font-semibold text-white hover:opacity-85 disabled:opacity-30',
              s === 'BUY' ? 'bg-buy' : 'bg-sell',
            )}
          >
            {s[0]}
          </button>
        ))}
      </div>
      {side ? <TradeWindow {...props} initialSide={side} onClose={() => setSide(null)} /> : null}
    </>
  );
}
