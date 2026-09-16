'use client';

import { useState } from 'react';

import type { Side } from '@/lib/charges/types';
import { cx } from '@/components/ui/primitives';
import { TradeWindow, type TradeWindowProps } from './trade-window';

type Props = Omit<TradeWindowProps, 'initialSide' | 'onClose'>;

/** Kite's B / S buttons on a watchlist row; opens the trade window on that side. */
export function TradeLauncher(props: Props) {
  const [side, setSide] = useState<Side | null>(null);
  const disabled = !props.instrument.cnc;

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
              'h-7 w-7 rounded-sm text-xs font-semibold text-white disabled:opacity-30',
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
