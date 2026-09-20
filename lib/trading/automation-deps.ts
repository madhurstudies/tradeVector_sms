/**
 * The app's wiring for `runAutomation` and `fillQueuedOrders`: the real
 * provider, the user's charge profile for rates and the square-off penalty,
 * and the provider's corporate events — asked once per scrip per IST day per
 * process, so the in-session check (every 40 s while a tab is open) records
 * an ex-date split before it judges a stop against post-split bars, at the
 * cost of one events call per held scrip per day.
 */

import { getActiveProfile, ratesFromProfile } from '@/lib/charges/profile';
import type { Exchange } from '@/lib/charges/types';
import type { Instrument } from '@/lib/db/schema';
import { getMarketClock, getQuoteProvider } from '@/lib/market';
import { getQuotesFor } from '@/lib/market/quotes';
import { fromDb } from '@/lib/money';
import { istDateKey } from '@/lib/time/ist';
import { runAutomation, type AutomationSummary } from './automation';
import type { IngestedAction } from './corporate-actions';

const eventsSeen = new Map<string, Promise<IngestedAction[]>>();

/** The provider's splits and dividends for a scrip, fetched once per IST day per process. */
export async function appGetEvents(instrument: Instrument): Promise<IngestedAction[]> {
  const provider = getQuoteProvider();
  if (!provider.getCorporateEvents) return [];
  const marketClock = await getMarketClock();
  const key = `${instrument.exchange}:${instrument.symbol}:${istDateKey(marketClock.now())}`;
  let pending = eventsSeen.get(key);
  if (!pending) {
    pending = provider.getCorporateEvents(instrument.symbol, instrument.exchange as Exchange).catch((error: unknown) => {
      eventsSeen.delete(key); // a failed fetch is retried next time
      throw error;
    });
    eventsSeen.set(key, pending);
  }
  return pending;
}

export async function runAppAutomation(opts: { userId?: string; log?: (m: string) => void } = {}): Promise<AutomationSummary> {
  const marketClock = await getMarketClock();
  return runAutomation({
    marketClock,
    provider: getQuoteProvider(),
    userId: opts.userId,
    log: opts.log,
    getRates: async (userId) => ratesFromProfile(await getActiveProfile(userId)),
    getSquareOffPenalty: async (userId) => fromDb((await getActiveProfile(userId)).squareoffPenaltyPaise),
    getEvents: appGetEvents,
    getQuotes: (targets) => getQuotesFor(targets),
  });
}
