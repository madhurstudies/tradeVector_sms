import type { Metadata } from 'next';
import Link from 'next/link';

import { CorporateActionForm, type ScripOption } from '@/components/settings/corporate-action-form';
import { Badge, Card } from '@/components/ui/primitives';
import { requireUser } from '@/lib/auth/session';
import { listCorporateActions } from '@/lib/db/queries/corporate-actions';
import { listOpenPositions } from '@/lib/db/queries/positions';
import { listWatchlistItems } from '@/lib/db/queries/watchlist';
import { getMarketClock } from '@/lib/market';
import { formatIST } from '@/lib/time';
import { describeCorporateEvent } from '@/lib/trading/corporate-action-input';
import { addCorporateActionAction } from './actions';

export const metadata: Metadata = { title: 'Corporate actions' };

export default async function Page() {
  const user = await requireUser();
  const [held, watched, onFile, marketClock] = await Promise.all([listOpenPositions(user.id), listWatchlistItems(user.id), listCorporateActions(100), getMarketClock()]);
  const today = marketClock.tradingDayIST();

  const scrips = new Map<number, ScripOption>();
  for (const { instrument } of held) scrips.set(instrument.id, { id: instrument.id, symbol: instrument.symbol, exchange: instrument.exchange, companyName: instrument.companyName, held: true });
  for (const { instrument } of watched) if (!scrips.has(instrument.id)) scrips.set(instrument.id, { id: instrument.id, symbol: instrument.symbol, exchange: instrument.exchange, companyName: instrument.companyName, held: false });

  return (
    <div className="flex flex-col gap-4">
      <Card title="Corporate actions" action={<Link href="/settings" className="text-[11px] text-muted hover:text-fg">← Settings</Link>}>
        <p className="text-sm">
          A split or bonus changes how many shares you hold without changing what you paid; a dividend puts cash in the ledger. Miss one and a position looks like a 50 % loss overnight — Charter §6 calls it the silent killer. The job asks the feed for splits and dividends on every scrip you hold and records them here; anything the feed does not know, you enter by hand.
        </p>
        <ul className="mt-3 list-disc pl-5 text-xs text-muted">
          <li>On the ex-date, every open position in the scrip is rescaled: quantity up, average and stop / target down, cost unchanged; fractional shares are dropped (the real company pays those in cash).</li>
          <li>A dividend is credited per share held in CNC on the ex-date, as a <span className="tnum">DIVIDEND</span> ledger row.</li>
          <li>Each action is applied once, whoever runs the check — you, the 11:35 job, or the 15:40 one.</li>
          <li>A position that opened more than 25 % from yesterday&apos;s close with nothing on file is flagged &ldquo;gap — split?&rdquo; on its row.</li>
        </ul>
      </Card>

      <Card title="Record one by hand">
        {scrips.size === 0 ? (
          <p className="text-sm text-muted">
            Add the scrip to your <Link href="/watchlist" className="underline">watchlist</Link> first — the list here is what you hold or watch.
          </p>
        ) : (
          <CorporateActionForm action={addCorporateActionAction} scrips={[...scrips.values()]} today={today} />
        )}
      </Card>

      <Card title={`On file · ${onFile.length}`}>
        {onFile.length === 0 ? (
          <p className="text-sm text-muted">Nothing yet. The job records what the feed reports for scrips you hold; you can add one above.</p>
        ) : (
          <div className="-mx-4 -my-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
                  <th className="px-4 py-2 font-medium">Ex-date</th>
                  <th className="px-4 py-2 font-medium">Scrip</th>
                  <th className="px-4 py-2 font-medium">Action</th>
                  <th className="px-4 py-2 font-medium">Source</th>
                  <th className="px-4 py-2 font-medium">Applied</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {onFile.map(({ action, instrument }) => (
                  <tr key={action.id}>
                    <td className="tnum whitespace-nowrap px-4 py-2">{action.exDate}</td>
                    <td className="px-4 py-2">
                      <span className="font-medium">{instrument.symbol}</span> <span className="text-[11px] text-muted">{instrument.exchange}</span>
                    </td>
                    <td className="px-4 py-2">{describeCorporateEvent(action)}</td>
                    <td className="px-4 py-2">
                      <Badge tone="neutral">{action.source}</Badge>
                    </td>
                    <td className="tnum whitespace-nowrap px-4 py-2 text-xs text-muted">
                      {action.appliedAt ? formatIST(action.appliedAt, { seconds: false }) : action.exDate > today ? `on ${action.exDate}` : 'pending'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
