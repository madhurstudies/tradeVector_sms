'use client';

import { useCallback, useRef, useState, type ReactNode } from 'react';

import { cx } from '@/components/ui/primitives';
import { useLocalPref } from '@/components/ui/use-local-pref';
import { ChartIcon } from './chart-icon';

/**
 * The dashboard's optional right-hand chart. A chart button in the corner
 * toggles it; the divider between the two halves drags (pointer) or nudges
 * (arrow keys). Both the toggle and the split are remembered per browser.
 * Under `lg` the halves stack, chart below — a drag handle is meaningless on
 * a phone.
 */

export interface SplitPaneProps {
  /** Shares the top row with the toggle button. */
  header?: ReactNode;
  left: ReactNode;
  right: ReactNode;
  /** Something to label the toggle with — the symbol the chart will show. */
  rightLabel: string;
}

const OPEN_KEY = 'tv.dashboardChart';
const RATIO_KEY = 'tv.dashboardSplit';
const MIN = 0.3;
const MAX = 0.75;
const DEFAULT_RATIO = 0.55;

export function SplitPane({ header, left, right, rightLabel }: SplitPaneProps) {
  const [openPref, setOpenPref] = useLocalPref(OPEN_KEY, '0');
  const [ratioPref, setRatioPref] = useLocalPref(RATIO_KEY, String(DEFAULT_RATIO));
  const open = openPref === '1';
  const stored = Number(ratioPref);
  const ratio = stored >= MIN && stored <= MAX ? stored : DEFAULT_RATIO;
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const toggle = () => setOpenPref(open ? '0' : '1');

  const commit = useCallback(
    (r: number) => {
      const clamped = Math.min(MAX, Math.max(MIN, r));
      setRatioPref(clamped.toFixed(3));
    },
    [setRatioPref],
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    commit((e.clientX - rect.left) / rect.width);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setDragging(false);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') commit(ratio - 0.05);
    else if (e.key === 'ArrowRight') commit(ratio + 0.05);
    else if (e.key === 'Home') commit(MIN);
    else if (e.key === 'End') commit(MAX);
    else return;
    e.preventDefault();
  };

  return (
    <div className="flex flex-col gap-4" data-testid="split-pane" data-open={open ? '1' : '0'} data-ratio={ratio.toFixed(2)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">{header}</div>
        <button
          type="button"
          onClick={toggle}
          aria-pressed={open}
          aria-label={open ? `Hide the ${rightLabel} chart` : `Show the ${rightLabel} chart beside the dashboard`}
          title={open ? 'Hide chart' : `Chart · ${rightLabel}`}
          className={cx('inline-flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-xs transition-colors', open ? 'border-fg bg-bg-inset text-fg' : 'border-line text-muted hover:text-fg')}
          data-testid="split-toggle"
        >
          <ChartIcon />
          {open ? 'Hide chart' : 'Chart'}
        </button>
      </div>

      <div ref={containerRef} className={cx('flex flex-col gap-4 lg:flex-row lg:items-start', dragging && 'select-none')}>
        <div className="min-w-0 flex-1" style={open ? { flexBasis: `${(ratio * 100).toFixed(2)}%`, flexGrow: 0 } : undefined}>
          {left}
        </div>
        {open ? (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-valuemin={Math.round(MIN * 100)}
              aria-valuemax={Math.round(MAX * 100)}
              aria-valuenow={Math.round(ratio * 100)}
              aria-label="Resize the chart"
              tabIndex={0}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={onKeyDown}
              className={cx('hidden w-2 shrink-0 cursor-col-resize self-stretch rounded-sm transition-colors hover:bg-bg-inset focus-visible:bg-bg-inset focus-visible:outline-none lg:block', dragging && 'bg-bg-inset')}
              data-testid="split-handle"
            >
              <div className="mx-auto h-full w-px bg-line" />
            </div>
            <div className="min-w-0 flex-1 lg:sticky lg:top-16" data-testid="split-right">
              {right}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
