'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

import { TradeWindow, type TradeWindowProps } from './trade-window';

export type TradeWindowRequest = Omit<TradeWindowProps, 'onClose'>;

const OpenContext = createContext<(req: TradeWindowRequest) => void>(() => {});

/**
 * Owns the one open trade window for the whole app shell. The B / S and
 * Close buttons live inside rows that a successful order re-renders away —
 * a full Sell removes its Holdings row — and a window whose state lived in
 * that row vanished with it, taking the confirmation with it. Hosted at the
 * layout, the window survives the page's data changing underneath it.
 */
export function TradeWindowHost({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{ req: TradeWindowRequest; nonce: number } | null>(null);
  const open = useCallback((req: TradeWindowRequest) => {
    setCurrent((prev) => ({ req, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  return (
    <OpenContext.Provider value={open}>
      {children}
      {current ? <TradeWindow key={current.nonce} {...current.req} onClose={() => setCurrent(null)} /> : null}
    </OpenContext.Provider>
  );
}

export function useOpenTradeWindow(): (req: TradeWindowRequest) => void {
  return useContext(OpenContext);
}
