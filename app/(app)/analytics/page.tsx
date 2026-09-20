import type { Metadata } from 'next';
import Link from 'next/link';

import { Button, Card, EmptyState, Stat, cx } from '@/components/ui/primitives';
import { readAnalytics } from '@/lib/analytics/cache';
import type { Bucket, EdgeMetrics } from '@/lib/analytics/compute';
import { requireUser } from '@/lib/auth/session';
import { getMarketClock } from '@/lib/market';
import { formatPaise, formatSignedPaise, type Paise } from '@/lib/money';
import { formatIST } from '@/lib/time';
import { recomputeAnalyticsAction } from './actions';

export const metadata: Metadata = { title: 'Analytics' };
export const dynamic = 'force-dynamic';

function tone(p: Paise | null): 'neutral' | 'profit' | 'loss' {
  if (p === null || p === 0) return 'neutral';
  return p > 0 ? 'profit' : 'loss';
}
const pctText = (n: number | null, digits = 0) => (n === null ? '—' : `${n.toFixed(digits)}%`);
const ratioText = (n: number | null, digits = 2) => (n === null ? '—' : n.toFixed(digits));
const hours = (sec: number | null) => (sec === null ? '—' : sec < 3600 ? `${Math.round(sec / 60)} min` : sec < 86_400 ? `${(sec / 3600).toFixed(1)} h` : `${(sec / 86_400).toFixed(1)} d`);

const EXIT_LABEL: Record<string, string> = { TP_HIT: 'Target hit', SL_HIT: 'Stop hit', MANUAL: 'Closed by hand', AUTO_SQUAREOFF: 'Auto square-off' };

/**
 * Charter §15: where the project justifies itself. Every number is read from
 * `analytics_cache`, which is rewritten after every close; nothing here
 * aggregates the trades table on request.
 */
export default async function Page() {
  const user = await requireUser();
  const marketClock = await getMarketClock();
  const { payload: a, computedAt } = await readAnalytics(user.id, marketClock.now());
  const e = a.edge;
  const b = a.behaviour;

  if (a.trades === 0) {
    return (
      <div className="flex flex-col gap-4">
        <Card title="Analytics">
          <EmptyState title="Nothing to analyse yet" body="Every number here comes from closed positions — the ones whose net P&L is final. Close a trade and this page starts telling you things." action={<Link href="/watchlist" className="text-xs text-buy underline">Go to watchlist</Link>} />
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* §15.5 the one number */}
      <Card
        title="The one number"
        action={
          <form action={recomputeAnalyticsAction} className="flex items-center gap-2 text-[11px] text-muted">
            <span className="tnum">as of {formatIST(computedAt, { seconds: false })}</span>
            <Button type="submit" variant="ghost" className="h-7 px-2.5 text-xs">Recompute</Button>
          </form>
        }
      >
        <p className="text-base">
          <span className="font-semibold">Net expectancy: </span>
          <span className={cx('tnum font-semibold', a.headline.expectancyPaise !== null && a.headline.expectancyPaise < 0 ? 'text-loss' : 'text-profit')}>
            {a.headline.expectancyPaise === null ? '—' : `${formatSignedPaise(a.headline.expectancyPaise)} per trade`}
          </span>
          <span className="text-muted"> across {a.trades} closed position{a.trades === 1 ? '' : 's'}</span>
        </p>
        <p className="mt-1 text-sm text-muted">
          Net {formatSignedPaise(a.headline.netPaise)} after {formatPaise(a.headline.chargesPaise)} of charges. {a.cost.chargesPctOfGross !== null ? `Charges took ${pctText(a.cost.chargesPctOfGross, 1)} of your gross profit${a.cost.chargesPctOfGross >= 30 ? ' — above 30%, the strategy is not surviving friction.' : '.'}` : 'No gross profit to take a share of yet.'}
        </p>
      </Card>

      {/* §15.1 */}
      <Card title="Accuracy and edge">
        <EdgeGrid e={e} />
        {a.edgeByStyle.length > 1 ? (
          <div className="mt-4 border-t border-line pt-3">
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">By style — you are almost certainly better at one</p>
            <div className="-mx-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
                    <th className="px-4 py-2 font-medium">Style</th>
                    <th className="px-3 py-2 text-right font-medium">Trades</th>
                    <th className="px-3 py-2 text-right font-medium">Win rate</th>
                    <th className="px-3 py-2 text-right font-medium">Expectancy</th>
                    <th className="px-3 py-2 text-right font-medium">Exp. in R</th>
                    <th className="px-3 py-2 text-right font-medium">Profit factor</th>
                    <th className="px-3 py-2 text-right font-medium">Max drawdown</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {a.edgeByStyle.map(({ style, edge }) => (
                    <tr key={style}>
                      <td className="px-4 py-2 font-medium">{style}</td>
                      <td className="tnum px-3 py-2 text-right">{edge.trades}</td>
                      <td className="tnum px-3 py-2 text-right">{pctText(edge.winRatePct)}</td>
                      <td className={cx('tnum px-3 py-2 text-right', edge.expectancyPaise !== null && edge.expectancyPaise < 0 ? 'text-loss' : 'text-profit')}>{edge.expectancyPaise === null ? '—' : formatSignedPaise(edge.expectancyPaise)}</td>
                      <td className="tnum px-3 py-2 text-right">{ratioText(edge.expectancyR)}</td>
                      <td className="tnum px-3 py-2 text-right">{ratioText(edge.profitFactor)}</td>
                      <td className="tnum px-3 py-2 text-right">{formatPaise(edge.maxDrawdownPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Card>

      {/* §15.2 */}
      <Card title="Cost — your original motivation">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
          <Stat label="Total charges paid" value={formatPaise(a.cost.chargesPaise)} sub="brokerage, taxes, fees, DP, penalties" />
          <Stat label="Charges as % of gross P&L" value={pctText(a.cost.chargesPctOfGross, 1)} tone={a.cost.chargesPctOfGross !== null && a.cost.chargesPctOfGross >= 30 ? 'loss' : 'neutral'} sub="> 30% and the strategy does not survive friction" />
          <Stat label="Charges as % of turnover" value={pctText(a.cost.chargesPctOfTurnover, 3)} sub="your true cost of doing business" />
          <Stat label="DP charges paid" value={formatPaise(a.cost.dpChargesPaise)} sub="₹15.34 per scrip per selling day" />
          <Stat label="Fooled by charges" value={String(a.cost.fooledByCharges.length)} tone={a.cost.fooledByCharges.length > 0 ? 'loss' : 'neutral'} sub="gross profit, net loss" />
        </div>
        {a.cost.fooledByCharges.length > 0 ? (
          <div className="mt-4 border-t border-line pt-3">
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">The killer list — trades that looked like wins</p>
            <ul className="divide-y divide-line text-sm">
              {a.cost.fooledByCharges.map((t) => (
                <li key={t.positionId} className="tnum flex flex-wrap justify-between gap-2 py-1.5">
                  <span>Position #{t.positionId}</span>
                  <span>
                    gross <span className="text-profit">{formatSignedPaise(t.grossPaise)}</span> · charges {formatPaise(t.chargesPaise)} · net <span className="text-loss">{formatSignedPaise(t.netPaise)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {a.cost.byStyle.length > 0 ? (
          <div className="mt-4 border-t border-line pt-3">
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">Charges by style</p>
            <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              {a.cost.byStyle.map((s) => (
                <li key={s.style} className="tnum">
                  {s.style}: {formatPaise(s.chargesPaise)} over {s.trades} trade{s.trades === 1 ? '' : 's'}, net <span className={s.netPaise < 0 ? 'text-loss' : 'text-profit'}>{formatSignedPaise(s.netPaise)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <CurveTable curve={a.curve} />
      </Card>

      {/* §15.3 */}
      <Card title="Mindset — what the journal says">
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
          <Stat label="Disposition effect" value={ratioText(b.dispositionRatio)} tone={b.dispositionRatio !== null && b.dispositionRatio > 1.3 ? 'loss' : 'neutral'} sub={`losers held ${hours(b.avgHoldLosersSec)} vs winners ${hours(b.avgHoldWinnersSec)}; > 1.3 = holding losers, cutting winners`} />
          <Stat label="Stop-loss adherence" value={pctText(b.stopAdherencePct)} tone={b.stopAdherencePct !== null && b.stopAdherencePct < 80 ? 'loss' : 'neutral'} sub={`${b.plannedTrades} planned trade${b.plannedTrades === 1 ? '' : 's'}; a stop never widened`} />
          <Stat label="Plan adherence" value={pctText(b.planAdherencePct)} sub="ended at the stop or the target, not by hand" />
          <Stat label="Revenge trading" value={pctText(b.revenge.sharePct)} tone={b.revenge.trades > 0 ? 'loss' : 'neutral'} sub={b.revenge.trades > 0 ? `${b.revenge.trades} within 30 min of a loss · win rate ${pctText(b.revenge.winRatePct)} vs ${pctText(b.revenge.baselineWinRatePct)} overall` : 'no entries within 30 min of a loss'} />
          <Stat label="Overtrading" value={b.overtrading.correlation === null ? '—' : ratioText(b.overtrading.correlation)} tone={b.overtrading.correlation !== null && b.overtrading.correlation < -0.3 ? 'loss' : 'neutral'} sub={b.overtrading.days < 5 ? `needs 5 days with closes (${b.overtrading.days} so far)` : 'trades per day vs that day’s net; negative = more trades, less money'} />
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <BucketTable title="Setup tag — which of your setups works" buckets={b.bySetup} />
          <BucketTable title="Conviction calibration — can you tell a good setup from a bad one?" buckets={b.byConviction} keyLabel={(k) => `${k} of 5`} />
          <BucketTable title="Feeling at entry vs outcome" buckets={b.byEmotion} />
          <BucketTable title="How positions ended" buckets={b.byExitReason} keyLabel={(k) => EXIT_LABEL[k] ?? k} />
          <BucketTable title="Hour of entry (IST)" buckets={b.byHourOfEntry} />
          <BucketTable title="Day of the week" buckets={b.byWeekday} />
        </div>
        {b.mistakes.length > 0 ? (
          <div className="mt-4 border-t border-line pt-3">
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">Mistakes you ticked at exit</p>
            <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {b.mistakes.map((m) => (
                <li key={m.tag} className="tnum">
                  {m.tag.replace('_', ' ')} <span className="text-muted">× {m.count}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>

      <p className="text-[11px] text-muted">
        Everything above is from closed positions only; open ones join when they close. A benchmark against NIFTY (Charter §15.4) is not built yet. Numbers refresh after every close — Recompute forces it.
      </p>
    </div>
  );
}

function EdgeGrid({ e }: { e: EdgeMetrics }) {
  return (
    <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
      <Stat label="Win rate" value={pctText(e.winRatePct)} sub={`${e.wins} won · ${e.losses} lost${e.flat ? ` · ${e.flat} flat` : ''}`} />
      <Stat label="Avg win / avg loss" value={e.avgWinPaise === null || e.avgLossPaise === null ? '—' : `${formatPaise(e.avgWinPaise)} / ${formatPaise(e.avgLossPaise)}`} sub="the other half of the win rate" />
      <Stat label="Expectancy" value={e.expectancyPaise === null ? '—' : `${formatSignedPaise(e.expectancyPaise)} / trade`} tone={tone(e.expectancyPaise)} sub="(WR × avg win) − (LR × avg loss)" />
      <Stat label="Expectancy in R" value={ratioText(e.expectancyR)} tone={e.expectancyR === null ? 'neutral' : e.expectancyR < 0 ? 'loss' : 'profit'} sub={`mean R over ${e.rTrades} trade${e.rTrades === 1 ? '' : 's'} with a stop`} />
      <Stat label="Profit factor" value={ratioText(e.profitFactor)} sub="> 1.5 decent · > 2 good" />
      <Stat label="Required win rate" value={pctText(e.requiredWinRatePct)} sub="to break even at your payoff" />
      <Stat label="Max drawdown" value={formatPaise(e.maxDrawdownPaise)} tone={e.maxDrawdownPaise > 0 ? 'loss' : 'neutral'} sub="deepest fall of the net curve" />
      <Stat label="Max consecutive losses" value={String(e.maxConsecutiveLosses)} sub="the streak to mentally prepare for" />
    </div>
  );
}

function BucketTable({ title, buckets, keyLabel }: { title: string; buckets: Bucket[]; keyLabel?: (k: string) => string }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</p>
      {buckets.length === 0 ? (
        <p className="text-xs text-muted">Nothing recorded yet.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
              <th className="py-1 font-medium">&nbsp;</th>
              <th className="py-1 text-right font-medium">Trades</th>
              <th className="py-1 text-right font-medium">Win rate</th>
              <th className="py-1 text-right font-medium">Net</th>
              <th className="py-1 text-right font-medium">Per trade</th>
              <th className="py-1 text-right font-medium">Avg R</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {buckets.map((x) => (
              <tr key={x.key}>
                <td className="py-1">{keyLabel ? keyLabel(x.key) : x.key}</td>
                <td className="tnum py-1 text-right">{x.trades}</td>
                <td className="tnum py-1 text-right">{pctText(x.winRatePct)}</td>
                <td className={cx('tnum py-1 text-right', x.netPaise < 0 ? 'text-loss' : x.netPaise > 0 ? 'text-profit' : '')}>{formatSignedPaise(x.netPaise)}</td>
                <td className="tnum py-1 text-right">{x.expectancyPaise === null ? '—' : formatSignedPaise(x.expectancyPaise)}</td>
                <td className="tnum py-1 text-right">{ratioText(x.avgR)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Gross vs net after every close: the gap between the columns is the tuition. */
function CurveTable({ curve }: { curve: { at: string; positionId: number; netPaise: Paise; grossPaise: Paise; cumNetPaise: Paise; cumGrossPaise: Paise }[] }) {
  const shown = curve.slice(-15);
  return (
    <div className="mt-4 border-t border-line pt-3">
      <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">Gross vs net, close by close{curve.length > shown.length ? ` (last ${shown.length} of ${curve.length})` : ''}</p>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
              <th className="px-4 py-2 font-medium">Closed (IST)</th>
              <th className="px-3 py-2 text-right font-medium">Position</th>
              <th className="px-3 py-2 text-right font-medium">Gross</th>
              <th className="px-3 py-2 text-right font-medium">Net</th>
              <th className="px-3 py-2 text-right font-medium">Cumulative gross</th>
              <th className="px-3 py-2 text-right font-medium">Cumulative net</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((c) => (
              <tr key={c.positionId}>
                <td className="tnum px-4 py-1.5 whitespace-nowrap">{formatIST(new Date(c.at), { seconds: false })}</td>
                <td className="tnum px-3 py-1.5 text-right">#{c.positionId}</td>
                <td className={cx('tnum px-3 py-1.5 text-right', c.grossPaise < 0 ? 'text-loss' : 'text-profit')}>{formatSignedPaise(c.grossPaise)}</td>
                <td className={cx('tnum px-3 py-1.5 text-right', c.netPaise < 0 ? 'text-loss' : 'text-profit')}>{formatSignedPaise(c.netPaise)}</td>
                <td className="tnum px-3 py-1.5 text-right">{formatSignedPaise(c.cumGrossPaise)}</td>
                <td className={cx('tnum px-3 py-1.5 text-right font-medium', c.cumNetPaise < 0 ? 'text-loss' : 'text-profit')}>{formatSignedPaise(c.cumNetPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
