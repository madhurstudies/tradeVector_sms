/**
 * Stops, targets, resting limit orders, the 15:20 square-off and corporate
 * actions, decided on the day's bars (`lib/trading/automation.ts`).
 *
 * Runs weekdays at 11:35, 13:35, 15:40 and 16:10 IST. The two in-session
 * runs catch fills early so the pages are not stale for hours; the 15:40
 * run reconstructs whatever the session decided and squares off intraday
 * positions; 16:10 is the retry for a late feed. Every run is idempotent —
 * each effect is guarded by state the effect itself changes — and the
 * day's SUCCEEDED row is written only after the post-close run.
 */

import { getMarketClock } from '@/lib/market';
import { SESSION_BOUNDARIES } from '@/lib/market/market-clock';
import { istParts } from '@/lib/time/ist';
import { runAppAutomation } from '@/lib/trading/automation-deps';
import { runJob } from './_runner';

await runJob('automation', async ({ log }) => {
  const marketClock = await getMarketClock();
  const now = marketClock.now();
  if (!marketClock.isTradingDay(now)) {
    return { detail: 'not a trading day — skipped', transient: true };
  }
  const summary = await runAppAutomation({ log });
  const detail = `corporate ${summary.corporateRecorded} recorded / ${summary.corporateApplied} applied · limits ${summary.limitsFilled} filled / ${summary.limitsRejected} rejected · stops ${summary.stopsHit} · targets ${summary.targetsHit} · squared off ${summary.squaredOff} · waiting ${summary.waiting}`;
  const afterClose = istParts(now).minutesOfDay >= SESSION_BOUNDARIES.normalEnd;
  // In-session runs never close the day; the post-close run does, unless something is still waiting for bars.
  return { detail, transient: !afterClose || summary.waiting > 0 };
});
