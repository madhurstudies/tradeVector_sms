'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { TradeWindow, type TradeWindowProps } from './trade-window';

export type TradeWindowRequest = Omit<TradeWindowProps, 'onClose'>;

const OpenContext = createContext<{ open: (req: TradeWindowRequest) => void; update: (req: TradeWindowRequest) => void }>({ open: () => {}, update: () => {} });

/**
 * Owns the one open trade window for the whole app shell. The B / S and
 * Close buttons live inside rows that a successful order re-renders away —
 * a full Sell removes its Holdings row — and a window whose state lived in
 * that row vanished with it, taking the confirmation with it. Hosted at the
 * layout, the window survives the page's data changing underneath it — and
 * follows it: every live refresh hands the launcher fresh props, and an open
 * window for the same scrip takes them (quote, cash, holdings), keeping its
 * own side / product / quantity.
 */
export function TradeWindowHost({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{ req: TradeWindowRequest; nonce: number } | null>(null);
  const open = useCallback((req: TradeWindowRequest) => {
    setCurrent((prev) => ({ req, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);
  const update = useCallback((req: TradeWindowRequest) => {
    setCurrent((prev) =>
      prev && prev.req.instrument.id === req.instrument.id
        ? { ...prev, req: { ...req, initialSide: prev.req.initialSide, initialProduct: prev.req.initialProduct, initialQuantity: prev.req.initialQuantity } }
        : prev,
    );
  }, []);
  const ctx = useMemo(() => ({ open, update }), [open, update]);

  return (
    <OpenContext.Provider value={ctx}>
      {children}
      {current ? <TradeWindow key={current.nonce} {...current.req} onClose={() => setCurrent(null)} /> : null}
    </OpenContext.Provider>
  );
}

export function useOpenTradeWindow(): (req: TradeWindowRequest) => void {
  return useContext(OpenContext).open;
}

/** Called by a launcher whenever it renders with fresh server props: the open window for that scrip, if any, takes them. */
export function useSyncTradeWindow(req: TradeWindowRequest): void {
  const { update } = useContext(OpenContext);
  useEffect(() => update(req), [update, req]);
}
