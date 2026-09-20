import type { Metadata } from 'next';
import Link from 'next/link';

import { placeOrderAction } from '@/app/(app)/trade/actions';
import { AutoRefresh } from '@/components/auto-refresh';
import { ChartPanel } from '@/components/chart/chart-panel';
import { TradeLauncher } from '@/components/trade/trade-launcher';
import { Badge, Card, EmptyState, Input, cx } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { tradeLauncherProps } from '@/lib/chart/trade-props';
import { getInstrumentById, searchInstruments, type InstrumentHit } from '@/lib/db/queries/instruments';
import { listWatchlistItems } from '@/lib/db/queries/watchlist';
import { timeframeById } from '@/lib/market/timeframes';

export const metadata: Metadata = { title: 'Chart' };
export const dynamic = 'force-dynamic';

type Params = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
}

/**
 * The Chart tab. `?instrument=ID` picks the scrip (the icons on the watchlist,
 * the search results and the position rows link here); without it, the first
 * watchlist item; without that, RELIANCE. `?q=` searches. `?tf=` presets the
 * timeframe. The B / S buttons in the chart header open the same trade window
 * as everywhere else.
 */
export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const params = await searchParams;
  const wantedId = Number(one(params.instrument));
  const q = one(params.q).trim().slice(0, 40);
  const tf = timeframeById(one(params.tf));

  const [watchlist, hits] = await Promise.all([listWatchlistItems(user.id), q ? searchInstruments(q, 8) : Promise.resolve([] as InstrumentHit[])]);

  let hit: InstrumentHit | null = null;
  if (Number.isInteger(wantedId) && wantedId > 0) hit = await getInstrumentById(wantedId);
  if (!hit && watchlist[0]) hit = await getInstrumentById(watchlist[0].instrument.id);
  if (!hit) hit = (await searchInstruments('RELIANCE', 5)).find((h) => h.exchange === 'NSE') ?? null;

  const props = hit ? await tradeLauncherProps(user.id, hit) : null;

  return (
    <div className="flex flex-col gap-4">
      <AutoRefresh live={Boolean(props?.live)} />
      <Card title="Pick a scrip">
        <div className="flex flex-col gap-3">
          <form method="get" action="/chart" className="flex gap-2">
            {hit ? <input type="hidden" name="instrument" value={hit.id} /> : null}
            <Input name="q" defaultValue={q} placeholder="Search a stock — RELIANCE, tcs, mahindra…" aria-label="Search instruments for the chart" autoComplete="off" spellCheck={false} className="h-9" />
            <button type="submit" className="h-9 rounded-sm border border-line px-3 text-xs text-fg hover:bg-bg-inset">Search</button>
          </form>
          {q ? (
            hits.length === 0 ? (
              <p className="text-xs text-muted">No listed scrip matches &ldquo;{q}&rdquo;.</p>
            ) : (
              <ul className="divide-y divide-line rounded-sm border border-line" aria-label="Search results">
                {hits.map((h) => (
                  <li key={h.id}>
                    <Link href={`/chart?instrument=${h.id}`} className="flex items-center gap-3 px-3 py-2 hover:bg-bg-inset">
                      <span className="text-sm font-medium">{h.symbol}</span>
                      <Badge tone={h.exchange === 'NSE' ? 'neutral' : 'closed'}>{h.exchange}</Badge>
                      <span className="truncate text-xs text-muted">{h.companyName}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )
          ) : null}
          {watchlist.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Watchlist">
              <span className="text-[11px] text-muted">Watchlist:</span>
              {watchlist.map((it) => (
                <Link
                  key={it.itemId}
                  href={`/chart?instrument=${it.instrument.id}`}
                  aria-current={hit?.id === it.instrument.id ? 'true' : undefined}
                  className={cx('h-7 rounded-sm border px-2.5 text-xs leading-7 transition-colors', hit?.id === it.instrument.id ? 'border-fg bg-bg-inset text-fg' : 'border-line text-muted hover:text-fg')}
                >
                  {it.instrument.symbol}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </Card>

      {hit && props ? (
        <ChartPanel
          instrumentId={hit.id}
          symbol={hit.symbol}
          exchange={hit.exchange}
          companyName={hit.companyName}
          live={props.live}
          initialTimeframe={tf?.id}
          variant="full"
          trade={
            <TradeLauncher
              instrument={props.instrument}
              quote={props.quote}
              rates={props.rates}
              cashPaise={props.cashPaise}
              held={props.held}
              dpAlreadyChargedToday={props.dpAlreadyChargedToday}
              acceptsOrders={props.acceptsOrders}
              sessionLabel={props.sessionLabel}
              nextOpen={props.nextOpen}
              now={props.now}
              action={placeOrderAction}
            />
          }
        />
      ) : (
        <EmptyState title="No scrip to chart yet" body="Search above, or add something to the watchlist." />
      )}

      <p className="text-[11px] text-muted">
        Bars come from the same delayed feed as the quotes and are never stored — the chart asks for them each time. Your fills are the dots; they sit on whichever bar contains the fill, so they stay put as you zoom out. One-minute bars are the finest the feed offers; there is no tick or seconds data.
      </p>
    </div>
  );
}
