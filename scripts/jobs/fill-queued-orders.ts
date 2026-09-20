/**
 * Fill the orders that were queued outside market hours, at the session's
 * opening price (Charter §5.1: QUEUED → OPEN → FILLED).
 *
 * Runs weekdays at 09:35 and 10:35 IST via GitHub Actions. The feed is about
 * fifteen minutes behind, so the day's open is usually visible by 09:30; the
 * second run catches a late feed or a late runner. Idempotent: a request is
 * resolved inside its own fill transaction, so a run can be repeated safely,
 * and the day's SUCCEEDED row is only written once nothing is left waiting.
 *
 * Outside market hours the job does nothing — on a holiday, or if the
 * scheduler fires late enough to miss the session, the requests expire on
 * the next run rather than filling on a day the trader did not choose.
 */

import { getActiveRates } from '@/lib/charges/profile';
import { getMarketClock } from '@/lib/market';
import { getQuotesFor } from '@/lib/market/quotes';
import { appGetEvents } from '@/lib/trading/automation-deps';
import { fillQueuedOrders } from '@/lib/trading/queue-order';
import { runJob } from './_runner';

await runJob('fill-queued-orders', async ({ log }) => {
  const marketClock = await getMarketClock();
  const summary = await fillQueuedOrders({
    marketClock,
    getQuotes: (targets) => getQuotesFor(targets, { marketOpen: true }),
    getRates: getActiveRates,
    getEvents: appGetEvents,
    log,
  });

  if (summary.marketClosed) {
    return { detail: 'market not accepting orders — skipped', transient: true };
  }
  const detail = `filled ${summary.filled}, rejected ${summary.rejected}, expired ${summary.expired}, waiting ${summary.waiting}, for later sessions ${summary.future}`;
  // Leave the day open while anything is still waiting for its opening price.
  return { detail, transient: summary.waiting > 0 };
});
