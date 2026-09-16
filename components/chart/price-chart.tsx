'use client';

import { useEffect, useRef, useState } from 'react';

import type { ChartMarker } from '@/lib/chart/markers';
import type { ChartBar, ChartPayload } from '@/lib/chart/payload';
import { TIMEFRAMES } from '@/lib/market/timeframes';

/**
 * The canvas: TradingView Lightweight Charts™ (Apache-2.0), fed by
 * `/api/candles`. Candles, bars, line or area; a volume histogram underneath;
 * your fills as dots (buy below the bar, sell above); price lines for an
 * open position's average, stop and target. Times render in IST whatever
 * the browser's zone. The library is imported on the client only — it needs
 * a window — and the chart is rebuilt when the theme changes, reading the
 * app's colour tokens off the root element so light and dark both hold.
 */

import type { IChartApi, IPriceLine, ISeriesApi, ISeriesMarkersPluginApi, Time, UTCTimestamp } from 'lightweight-charts';

export type ChartStyle = 'candles' | 'bars' | 'line' | 'area';

type Lib = typeof import('lightweight-charts');

interface ChartState {
  chart: IChartApi;
  series: ISeriesApi<'Candlestick' | 'Bar' | 'Line' | 'Area'>;
  volume: ISeriesApi<'Histogram'>;
  markers: ISeriesMarkersPluginApi<Time>;
  priceLines: IPriceLine[];
  lib: Lib;
  tokens: Tokens;
  style: ChartStyle;
  lastFitKey: string;
}

export interface PriceChartProps {
  payload: ChartPayload | null;
  style: ChartStyle;
  /** Bumps when the timeframe changes so the view refits; a refresh keeps the user's zoom. */
  fitKey: string;
  className?: string;
}

interface Tokens {
  bg: string;
  fg: string;
  muted: string;
  line: string;
  buy: string;
  sell: string;
  profit: string;
  loss: string;
}

/** `rgb(r g b)` (the app's tokens) or any `rgb(...)` → `rgba(r, g, b, a)`, which every canvas accepts. */
function alpha(color: string, a: number): string {
  const nums = color.match(/[\d.]+/g);
  if (!nums || nums.length < 3) return color;
  return `rgba(${nums[0]}, ${nums[1]}, ${nums[2]}, ${a})`;
}

function readTokens(): Tokens {
  const cs = getComputedStyle(document.documentElement);
  const rgb = (name: string, fallback: string) => {
    const v = cs.getPropertyValue(name).trim();
    return v ? `rgb(${v})` : fallback;
  };
  return {
    bg: rgb('--bg-subtle', '#fff'),
    fg: rgb('--fg', '#111'),
    muted: rgb('--muted', '#737373'),
    line: rgb('--border', '#e5e5e5'),
    buy: rgb('--buy', '#4274ff'),
    sell: rgb('--sell', '#ff5c4a'),
    profit: rgb('--profit', '#069455'),
    loss: rgb('--loss', '#db3939'),
  };
}

const IST = 'Asia/Kolkata';
const fmtTime = new Intl.DateTimeFormat('en-IN', { timeZone: IST, hour: '2-digit', minute: '2-digit', hour12: false });
const fmtDay = new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: '2-digit', month: 'short' });
const fmtDayYear = new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric' });
const fmtMonth = new Intl.DateTimeFormat('en-IN', { timeZone: IST, month: 'short' });
const fmtYear = new Intl.DateTimeFormat('en-IN', { timeZone: IST, year: 'numeric' });
const fmtFull = new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

export interface HoverInfo {
  bar: ChartBar;
  markers: ChartMarker[];
}

export function PriceChart({ payload, style, fitKey, className }: PriceChartProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [ready, setReady] = useState(false);
  // Everything the chart owns lives here so effects can talk to each other without re-renders.
  const stateRef = useRef<ChartState | null>(null);
  const payloadRef = useRef(payload);
  useEffect(() => {
    payloadRef.current = payload;
  }, [payload]);

  // Build (and rebuild on theme change) the chart itself.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let observer: MutationObserver | null = null;

    async function build() {
      const lib = await import('lightweight-charts');
      if (disposed || !host) return;
      const tokens = readTokens();
      const intraday = TIMEFRAMES.find((t) => t.id === payloadRef.current?.timeframe)?.intraday ?? false;
      const chart = lib.createChart(host, {
        autoSize: true,
        layout: {
          background: { type: lib.ColorType.Solid, color: tokens.bg },
          textColor: tokens.muted,
          fontFamily: 'ui-sans-serif, system-ui, sans-serif',
          fontSize: 11,
          attributionLogo: true,
        },
        grid: { vertLines: { color: tokens.line }, horzLines: { color: tokens.line } },
        rightPriceScale: { borderColor: tokens.line, scaleMargins: { top: 0.08, bottom: 0.22 } },
        timeScale: {
          borderColor: tokens.line,
          timeVisible: intraday,
          secondsVisible: false,
          rightOffset: 4,
          tickMarkFormatter: (time: Time, tickType: import('lightweight-charts').TickMarkType) => {
            const d = new Date((time as number) * 1000);
            switch (tickType) {
              case lib.TickMarkType.Year:
                return fmtYear.format(d);
              case lib.TickMarkType.Month:
                return fmtMonth.format(d);
              case lib.TickMarkType.DayOfMonth:
                return fmtDay.format(d);
              default:
                return fmtTime.format(d);
            }
          },
        },
        localization: {
          locale: 'en-IN',
          timeFormatter: (time: Time) => {
            const d = new Date((time as number) * 1000);
            return intraday ? fmtFull.format(d) : fmtDayYear.format(d);
          },
          priceFormatter: (p: number) => p.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        },
        crosshair: { mode: lib.CrosshairMode.Normal },
        handleScroll: { vertTouchDrag: false },
      });

      const series = addMainSeries(lib, chart, style, tokens);
      const volume = chart.addSeries(lib.HistogramSeries, { priceScaleId: 'volume', priceFormat: { type: 'volume' }, color: tokens.muted, lastValueVisible: false, priceLineVisible: false });
      chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      const markers = lib.createSeriesMarkers(series, []);

      chart.subscribeCrosshairMove((param) => {
        const p = payloadRef.current;
        if (!param.time || !p) {
          setHover(null);
          return;
        }
        const t = param.time as number;
        const bar = p.bars.find((b) => b.time === t);
        if (!bar) {
          setHover(null);
          return;
        }
        setHover({ bar, markers: p.markers.filter((m) => m.time === t) });
      });

      stateRef.current = { chart, series, volume, markers, priceLines: [], lib, tokens, style, lastFitKey: '' };
      setReady(true);
      applyData(stateRef.current, payloadRef.current, fitKey, true);

      // Rebuild on theme change: the tokens are read once at build time.
      observer = new MutationObserver(() => {
        const next = readTokens();
        if (next.bg !== tokens.bg && !disposed) {
          teardown();
          void build();
        }
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    }

    function teardown() {
      observer?.disconnect();
      observer = null;
      const s = stateRef.current;
      if (s) {
        s.markers.detach();
        s.chart.remove();
        stateRef.current = null;
      }
      setReady(false);
    }

    void build();
    return () => {
      disposed = true;
      teardown();
    };
    // The chart is built once per mount and per theme; data and style changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Data / timeframe changes.
  useEffect(() => {
    const s = stateRef.current;
    if (!s || !ready) return;
    applyData(s, payload, fitKey, false);
  }, [payload, fitKey, ready]);

  // Style changes swap the main series and re-attach the markers.
  useEffect(() => {
    const s = stateRef.current;
    if (!s || !ready || s.style === style) return;
    s.markers.detach();
    for (const l of s.priceLines) s.series.removePriceLine(l);
    s.priceLines = [];
    s.chart.removeSeries(s.series);
    s.series = addMainSeries(s.lib, s.chart, style, s.tokens);
    s.markers = s.lib.createSeriesMarkers(s.series, []);
    s.style = style;
    applyData(s, payload, fitKey, false);
  }, [style, ready, payload, fitKey]);

  const barCount = payload?.bars.length ?? 0;
  const markerCount = payload?.markers.length ?? 0;

  return (
    <div className={className} data-testid="price-chart" data-bars={barCount} data-markers={markerCount} data-timeframe={payload?.timeframe ?? ''} data-style={style} data-ready={ready ? '1' : '0'}>
      <div className="relative h-full w-full">
        <div ref={hostRef} className="h-full w-full" />
        <Legend hover={hover} payload={payload} />
        {payload && barCount === 0 ? (
          <p className="absolute inset-0 flex items-center justify-center text-xs text-muted">No bars for this timeframe — the source returned nothing.</p>
        ) : null}
      </div>
    </div>
  );
}

function addMainSeries(lib: Lib, chart: IChartApi, style: ChartStyle, t: Tokens): ChartState['series'] {
  switch (style) {
    case 'bars':
      return chart.addSeries(lib.BarSeries, { upColor: t.profit, downColor: t.loss, thinBars: false });
    case 'line':
      return chart.addSeries(lib.LineSeries, { color: t.buy, lineWidth: 2 });
    case 'area':
      return chart.addSeries(lib.AreaSeries, { lineColor: t.buy, topColor: alpha(t.buy, 0.35), bottomColor: alpha(t.buy, 0.02), lineWidth: 2 });
    default:
      return chart.addSeries(lib.CandlestickSeries, { upColor: t.profit, downColor: t.loss, borderUpColor: t.profit, borderDownColor: t.loss, wickUpColor: t.profit, wickDownColor: t.loss });
  }
}

function applyData(s: ChartState, payload: ChartPayload | null, fitKey: string, firstPaint: boolean) {
  const { lib, series, volume, markers, tokens } = s;
  if (!payload) {
    series.setData([]);
    volume.setData([]);
    markers.setMarkers([]);
    return;
  }
  const intraday = TIMEFRAMES.find((t) => t.id === payload.timeframe)?.intraday ?? false;
  s.chart.applyOptions({
    timeScale: { timeVisible: intraday },
    localization: {
      timeFormatter: (time: Time) => {
        const d = new Date((time as number) * 1000);
        return intraday ? fmtFull.format(d) : fmtDayYear.format(d);
      },
    },
  });

  const bars = payload.bars;
  if (s.style === 'line' || s.style === 'area') {
    series.setData(bars.map((b) => ({ time: b.time as UTCTimestamp, value: b.close })));
  } else {
    series.setData(bars.map((b) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close })));
  }
  volume.setData(
    bars.map((b) => ({
      time: b.time as UTCTimestamp,
      value: b.volume,
      color: b.close >= b.open ? alpha(tokens.profit, 0.35) : alpha(tokens.loss, 0.35),
    })),
  );

  markers.setMarkers(
    payload.markers.map((m) => ({
      time: m.time as UTCTimestamp,
      position: m.side === 'BUY' ? 'belowBar' : 'aboveBar',
      shape: 'circle',
      color: m.side === 'BUY' ? tokens.buy : tokens.sell,
      size: 1.4,
      text: m.text,
      id: `trade-${m.tradeId}`,
    })),
  );

  for (const l of s.priceLines) series.removePriceLine(l);
  s.priceLines = [];
  for (const p of payload.positions) {
    s.priceLines.push(series.createPriceLine({ price: p.avgEntry, color: tokens.fg, lineWidth: 1, lineStyle: lib.LineStyle.Dotted, axisLabelVisible: true, title: `${p.product} avg · ${p.quantity}` }));
    if (p.stopLoss !== null) s.priceLines.push(series.createPriceLine({ price: p.stopLoss, color: tokens.loss, lineWidth: 1, lineStyle: lib.LineStyle.Dashed, axisLabelVisible: true, title: 'SL' }));
    if (p.target !== null) s.priceLines.push(series.createPriceLine({ price: p.target, color: tokens.profit, lineWidth: 1, lineStyle: lib.LineStyle.Dashed, axisLabelVisible: true, title: 'Target' }));
  }

  if (firstPaint || s.lastFitKey !== fitKey) {
    s.chart.timeScale().fitContent();
    s.lastFitKey = fitKey;
  }
}

function Legend({ hover, payload }: { hover: HoverInfo | null; payload: ChartPayload | null }) {
  const bar = hover?.bar ?? payload?.bars[payload.bars.length - 1] ?? null;
  if (!bar) return null;
  const up = bar.close >= bar.open;
  const fmt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const intraday = TIMEFRAMES.find((t) => t.id === payload?.timeframe)?.intraday ?? false;
  const when = intraday ? fmtFull.format(new Date(bar.time * 1000)) : fmtDayYear.format(new Date(bar.time * 1000));
  return (
    <div className="pointer-events-none absolute left-2 top-2 z-[2] flex flex-col gap-0.5 rounded-sm bg-bg-subtle/85 px-2 py-1 text-[11px]" data-testid="chart-legend">
      <div className="tnum flex flex-wrap gap-x-2 text-muted">
        <span>{when}</span>
        <span>O <span className="text-fg">{fmt(bar.open)}</span></span>
        <span>H <span className="text-fg">{fmt(bar.high)}</span></span>
        <span>L <span className="text-fg">{fmt(bar.low)}</span></span>
        <span>C <span className={up ? 'text-profit' : 'text-loss'}>{fmt(bar.close)}</span></span>
        <span>V <span className="text-fg">{bar.volume.toLocaleString('en-IN')}</span></span>
      </div>
      {hover?.markers.length ? (
        <div className="flex flex-wrap gap-x-2">
          {hover.markers.map((m) => (
            <span key={m.tradeId} className={m.side === 'BUY' ? 'text-buy' : 'text-sell'}>
              ● {m.text} · {m.product} · {fmtFull.format(new Date(m.executedAt))} IST
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
