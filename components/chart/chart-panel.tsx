'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';

import { Badge, cx } from '@/components/ui/primitives';
import { useHydrated, useLocalPref } from '@/components/ui/use-local-pref';
import type { ChartPayload } from '@/lib/chart/payload';
import { DELAYED_AFTER_SEC } from '@/lib/market/provider';
import { REFRESH_KEY, refreshMs } from '@/lib/market/refresh';
import { DEFAULT_TIMEFRAME, TIMEFRAMES, type TimeframeId } from '@/lib/market/timeframes';
import { PriceChart, type ChartStyle } from './price-chart';

/**
 * The chart with its controls: timeframe, style, the delayed quote, your
 * B / S buttons (rendered by the server page and passed in, so the trade
 * window gets the same props it gets on the watchlist), and the source line.
 * Fetches `/api/candles` itself and refreshes every Settings → Live prices
 * seconds while the market is live and the tab is visible — never when either is not (CLAUDE.md:
 * no polling when the market is closed or the tab is hidden).
 */

export interface ChartPanelProps {
  instrumentId: number;
  symbol: string;
  exchange: string;
  companyName: string;
  /** From the server: pre-open through square-off. Drives the refresh timer. */
  live: boolean;
  /** The B / S launcher for this scrip, rendered on the server. */
  trade?: ReactNode;
  initialTimeframe?: TimeframeId;
  /** Compact: the dashboard split; full: the Chart page. */
  variant?: 'compact' | 'full';
  className?: string;
}

const STYLE_KEY = 'tv.chartStyle';
const TF_KEY = 'tv.chartTimeframe';

const STYLES: { id: ChartStyle; label: string; title: string }[] = [
  { id: 'candles', label: 'Candles', title: 'Candlesticks: open, high, low, close' },
  { id: 'bars', label: 'Bars', title: 'OHLC bars' },
  { id: 'line', label: 'Line', title: 'Closing prices' },
  { id: 'area', label: 'Area', title: 'Closing prices, filled' },
];

const fmtTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });

type Fetched = { ok: true; payload: ChartPayload } | { ok: false; error: string };

async function fetchChart(instrumentId: number, tf: TimeframeId, signal: AbortSignal): Promise<Fetched> {
  try {
    const res = await fetch(`/api/candles/${instrumentId}?tf=${tf}`, { signal, headers: { accept: 'application/json' } });
    if (res.status === 401) return { ok: false, error: 'Your session has ended — sign in again to see the chart.' };
    if (!res.ok) return { ok: false, error: `The chart could not load (${res.status}).` };
    return { ok: true, payload: (await res.json()) as ChartPayload };
  } catch (e) {
    if ((e as Error).name === 'AbortError') return { ok: false, error: '' };
    return { ok: false, error: 'The chart could not load — check the connection and try again.' };
  }
}

export function ChartPanel({ instrumentId, symbol, exchange, companyName, live, trade, initialTimeframe, variant = 'full', className }: ChartPanelProps) {
  // Per-viewer preferences, hydration-safe: the server sees the defaults, the client its stored choice.
  const [tfPref, setTfPref] = useLocalPref(TF_KEY, initialTimeframe ?? DEFAULT_TIMEFRAME);
  const [stylePref, setStylePref] = useLocalPref(STYLE_KEY, 'candles');
  const [refreshPref] = useLocalPref(REFRESH_KEY, '');
  const everyMs = refreshMs(refreshPref);
  const timeframe: TimeframeId = initialTimeframe ?? (TIMEFRAMES.some((t) => t.id === tfPref) ? (tfPref as TimeframeId) : DEFAULT_TIMEFRAME);
  const style: ChartStyle = STYLES.some((s) => s.id === stylePref) ? (stylePref as ChartStyle) : 'candles';
  const [payload, setPayload] = useState<ChartPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hydrated = useHydrated();
  // Loading is derived: the payload on screen is for another instrument or timeframe than the one asked for.
  const loading = !error && (payload === null || payload.instrumentId !== instrumentId || payload.timeframe !== timeframe);

  const apply = useCallback((r: Fetched) => {
    if (r.ok) {
      setPayload(r.payload);
      setError(null);
    } else if (r.error) {
      setError(r.error);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const controller = new AbortController();
    fetchChart(instrumentId, timeframe, controller.signal).then((r) => {
      if (!controller.signal.aborted) apply(r);
    });
    return () => controller.abort();
  }, [hydrated, instrumentId, timeframe, apply]);

  // Refresh while live and visible.
  useEffect(() => {
    if (!hydrated || !live || everyMs === 0) return;
    let controller: AbortController | null = null;
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      fetchChart(instrumentId, timeframe, signal).then((r) => {
        if (!signal.aborted) apply(r);
      });
    };
    const id = window.setInterval(tick, everyMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
      controller?.abort();
    };
  }, [hydrated, live, everyMs, instrumentId, timeframe, apply]);

  const pick = (tf: TimeframeId) => setTfPref(tf);
  const pickStyle = (s: ChartStyle) => setStylePref(s);

  const quote = payload?.quote ?? null;
  // Age against the payload's own clock, so the client never needs the wall clock.
  const delayed = quote && payload ? (Date.parse(payload.generatedAt) - Date.parse(quote.time)) / 1000 > DELAYED_AFTER_SEC : false;
  const change = quote && quote.prevClose ? quote.ltp - quote.prevClose : null;
  const changePct = quote && quote.prevClose && change !== null ? (change / quote.prevClose) * 100 : null;
  const fmt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const compact = variant === 'compact';

  return (
    <section className={cx('flex flex-col rounded-sm border border-line bg-bg-subtle', className)} data-testid="chart-panel" data-instrument={instrumentId} aria-label={`${symbol} chart`}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Link href={`/chart?instrument=${instrumentId}`} className="text-sm font-semibold hover:underline">{symbol}</Link>
            <Badge tone={exchange === 'NSE' ? 'neutral' : 'closed'}>{exchange}</Badge>
            {quote ? (
              <span className="tnum text-sm">
                ₹{fmt(quote.ltp)}
                {change !== null && changePct !== null ? (
                  <span className={cx('ml-1.5 text-xs', change > 0 ? 'text-profit' : change < 0 ? 'text-loss' : 'text-muted')}>
                    {change > 0 ? '▲' : change < 0 ? '▼' : ''} {changePct >= 0 ? '+' : ''}{changePct.toFixed(2)}%
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
          {!compact ? <p className="truncate text-[11px] text-muted">{companyName}</p> : null}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {quote ? (
            <span className="flex items-center gap-1 text-[10px] text-muted">
              {delayed ? <Badge tone="warn">DELAYED</Badge> : null}
              <span className="tnum">{fmtTime.format(new Date(quote.time))} IST</span>
            </span>
          ) : null}
          {trade}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-3 py-1.5">
        <div className="flex items-center gap-0.5" role="tablist" aria-label="Timeframe">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.id}
              type="button"
              role="tab"
              aria-selected={timeframe === tf.id}
              title={`${tf.label} bars · ${tf.covers}`}
              onClick={() => pick(tf.id)}
              className={cx('h-6 rounded-sm px-2 text-[11px] font-medium transition-colors', timeframe === tf.id ? 'bg-bg-inset text-fg' : 'text-muted hover:text-fg')}
            >
              {tf.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-0.5" role="tablist" aria-label="Chart style">
          {STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={style === s.id}
              title={s.title}
              onClick={() => pickStyle(s.id)}
              className={cx('h-6 rounded-sm px-2 text-[11px] transition-colors', style === s.id ? 'bg-bg-inset text-fg' : 'text-muted hover:text-fg')}
            >
              {s.label}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[10px] text-muted" aria-live="polite">
          {loading ? 'Loading…' : payload ? `${payload.bars.length} bars · ${payload.markers.length} of your fills` : ''}
        </span>
      </div>

      <div className={cx('relative w-full', compact ? 'h-[22rem]' : 'h-[26rem] md:h-[32rem]')}>
        {error ? (
          <div className="absolute inset-0 z-[2] flex items-center justify-center px-4 text-center text-xs text-loss" role="alert">
            {error}
          </div>
        ) : null}
        <PriceChart payload={payload} style={style} fitKey={`${instrumentId}:${timeframe}`} className="h-full w-full" />
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-1.5 text-[10px] text-muted">
        <span>
          <span className="text-buy">●</span> buy fill · <span className="text-sell">●</span> sell fill · dotted line: your average · dashed: stop / target · bars are ~15 min delayed and 1 minute is the finest the feed offers
        </span>
        <span>
          {payload?.source === 'fixture' ? 'Synthetic bars (dev fixture) · ' : ''}
          Charts by <a href="https://www.tradingview.com/" target="_blank" rel="noopener" className="underline">TradingView</a> Lightweight Charts™
        </span>
      </footer>
    </section>
  );
}
