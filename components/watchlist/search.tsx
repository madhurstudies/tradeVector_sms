'use client';

import { useEffect, useRef, useState, useTransition } from 'react';

import { ChartLink } from '@/components/chart/chart-link';
import { Badge, Button, Input, cx } from '@/components/ui/primitives';
import type { SearchHit } from '@/app/(app)/watchlist/actions';

interface Props {
  search: (query: string) => Promise<SearchHit[]>;
  add: (instrumentId: number) => Promise<{ ok: boolean; message?: string }>;
  /** Instruments already on the list — shown, but not addable twice. */
  watched: number[];
}

/**
 * Type a ticker or a company name; results arrive from a server function
 * after a short pause. Non-tradeable scrips are listed with the reason rather
 * than hidden — "why can't I buy this?" gets its answer here.
 */
export function WatchlistSearch({ search, add, watched }: Props) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const watchedSet = new Set(watched);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounced lookup; an empty query is answered without a round trip.
  useEffect(() => {
    const q = query.trim();
    timer.current = setTimeout(() => {
      startTransition(async () => {
        setHits(q.length === 0 ? [] : await search(q));
      });
    }, q.length === 0 ? 0 : 250);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [query, search]);

  function onAdd(id: number) {
    startTransition(async () => {
      const r = await add(id);
      setNotice(r.ok ? (r.message ?? null) : r.message ?? 'Could not add');
      if (r.ok) setQuery('');
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <Input
        value={query}
        onChange={(e) => {
          setNotice(null);
          setQuery(e.target.value);
        }}
        placeholder="Search a stock — RELIANCE, tcs, mahindra…"
        aria-label="Search instruments"
        autoComplete="off"
        spellCheck={false}
      />
      {notice ? <p className="text-xs text-muted">{notice}</p> : null}
      {query.trim() && (
        <ul className="divide-y divide-line rounded-sm border border-line" aria-busy={pending}>
          {hits.length === 0 && !pending ? (
            <li className="px-3 py-2 text-xs text-muted">No listed scrip matches “{query.trim()}”.</li>
          ) : null}
          {hits.map((h) => {
            const already = watchedSet.has(h.id);
            return (
              <li key={h.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{h.symbol}</span>
                    <Badge tone={h.exchange === 'NSE' ? 'neutral' : 'closed'}>{h.exchange}</Badge>
                    {!h.cnc ? (
                      <Badge tone="warn">not tradeable</Badge>
                    ) : !h.mis ? (
                      <Badge tone="warn">CNC only</Badge>
                    ) : null}
                  </div>
                  <p className="truncate text-xs text-muted">{h.companyName}</p>
                  {h.reason ? <p className="text-[11px] text-muted">{h.reason}</p> : null}
                </div>
                <ChartLink instrumentId={h.id} symbol={h.symbol} className="h-8 w-8" />
                <Button
                  type="button"
                  variant="ghost"
                  className={cx('h-8 px-3 text-xs', already && 'opacity-50')}
                  disabled={already || pending}
                  onClick={() => onAdd(h.id)}
                >
                  {already ? 'Added' : 'Add'}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
