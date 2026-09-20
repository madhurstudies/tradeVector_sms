import Link from "next/link";

import { ChartLink } from "@/components/chart/chart-link";
import { PlanEditor } from "@/components/positions/plan-editor";
import { TradeLauncher } from "@/components/trade/trade-launcher";
import { Badge, cx } from "@/components/ui/primitives";
import type { FormState } from "@/lib/auth/form-state";
import type { Exchange, Product } from "@/lib/charges/types";
import { sessionLabel } from "@/lib/market";
import { isDelayed } from "@/lib/market/provider";
import {
  formatPaise,
  formatSignedPaise,
  fromDb,
  type Paise,
} from "@/lib/money";
import { formatIST, formatISTTime } from "@/lib/time/ist";
import type { OpenPositionsView } from "@/lib/trading/open-positions";

function pnlTone(p: Paise): string {
  return p > 0 ? "text-profit" : p < 0 ? "text-loss" : "text-muted";
}

function pct(n: number): string {
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

/**
 * One table for both screens. Two P&L columns on purpose: the one every
 * broker shows, and the one you would actually bank after every charge.
 */
export function PositionsTable({
  view,
  product,
  action,
  planAction,
}: {
  view: OpenPositionsView;
  product: Product;
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  /** `updatePlanAction`: edit the stop / target the automation enforces. */
  planAction: (prev: FormState, formData: FormData) => Promise<FormState>;
}) {
  const { rows, totals, rates, cashPaise, marketClock, now } = view;
  const acceptsOrders = marketClock.acceptsOrders(now);
  const nextOpen = marketClock.nextOpen(now);
  const session = sessionLabel(marketClock.session(now));

  return (
    <div className="-mx-4 -my-4 overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
            <th className="px-4 py-2 font-medium">Instrument</th>
            <th className="px-3 py-2 text-right font-medium">Qty</th>
            <th className="px-3 py-2 text-right font-medium">Avg</th>
            <th className="px-3 py-2 text-right font-medium">LTP</th>
            {product === "CNC" ? (
              <th className="px-3 py-2 text-right font-medium">Invested</th>
            ) : null}
            <th className="px-3 py-2 text-right font-medium">P&L</th>
            <th
              className="px-3 py-2 text-right font-medium"
              title="Sold at the LTP through the same fill and charge model an order uses, minus every charge already paid"
            >
              Net if closed now
            </th>
            <th className="px-4 py-2 font-medium"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(
            ({
              position,
              instrument,
              quote,
              mark,
              tradeable,
              dpAlreadyChargedToday,
              staleIntraday,
              gapSuspectBps,
            }) => {
              const avg = fromDb(position.avgEntryPaise);
              return (
                <tr
                  key={position.id}
                  className={cx("align-top", staleIntraday && "bg-sell/5")}
                >
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{instrument.symbol}</span>
                      <Badge
                        tone={
                          instrument.exchange === "NSE" ? "neutral" : "closed"
                        }
                      >
                        {instrument.exchange}
                      </Badge>
                      {mark?.plan.slBreached ? (
                        <Badge tone="warn">below stop</Badge>
                      ) : null}
                      {mark?.plan.targetReached ? (
                        <Badge tone="open">target reached</Badge>
                      ) : null}
                      {staleIntraday ? (
                        <Badge tone="warn">not squared off</Badge>
                      ) : null}
                      {gapSuspectBps !== null ? (
                        <Link
                          href="/settings/corporate-actions"
                          title="Opened more than 25% away from yesterday's close with no corporate action on file — a split or bonus makes a position look like a loss overnight (Charter §6). Record it under Settings → Corporate actions."
                        >
                          <Badge tone="warn">
                            gap {pct(gapSuspectBps / 100)} — split?
                          </Badge>
                        </Link>
                      ) : null}
                    </div>
                    <p className="truncate text-[11px] text-muted">
                      {instrument.companyName}
                    </p>
                    <p className="tnum text-[11px] text-muted">
                      opened {formatIST(position.openedAt, { seconds: false })}
                      {position.plannedSlPaise !== null
                        ? ` · SL ${formatPaise(fromDb(position.plannedSlPaise))}${mark?.plan.slDistancePct !== null && mark?.plan.slDistancePct !== undefined ? ` (${pct(mark.plan.slDistancePct)})` : ""}`
                        : ""}
                      {position.plannedTargetPaise !== null
                        ? ` · target ${formatPaise(fromDb(position.plannedTargetPaise))}${mark?.plan.targetDistancePct !== null && mark?.plan.targetDistancePct !== undefined ? ` (${pct(mark.plan.targetDistancePct)})` : ""}`
                        : ""}
                      {position.slWidened ? " · stop widened" : ""}
                    </p>
                    <PlanEditor
                      positionId={position.id}
                      instrumentId={instrument.id}
                      plannedSl={
                        position.plannedSlPaise === null
                          ? null
                          : fromDb(position.plannedSlPaise)
                      }
                      plannedTarget={
                        position.plannedTargetPaise === null
                          ? null
                          : fromDb(position.plannedTargetPaise)
                      }
                      action={planAction}
                    />
                  </td>
                  <td className="tnum px-3 py-2.5 text-right">
                    {position.quantity}
                  </td>
                  <td className="tnum px-3 py-2.5 text-right">
                    {formatPaise(avg)}
                  </td>
                  <td className="tnum px-3 py-2.5 text-right">
                    {quote ? (
                      <>
                        <div>{formatPaise(quote.ltpPaise)}</div>
                        <div
                          className="text-[10px] text-muted"
                          title={`Source time ${formatISTTime(quote.quoteTime)} IST · ${quote.source}`}
                        >
                          {isDelayed(quote, now) ? <><Badge tone="warn">DELAYED</Badge>{" "}</> : null}
                          {formatISTTime(quote.quoteTime, { seconds: false })}
                        </div>
                      </>
                    ) : (
                      <span className="text-muted">no quote</span>
                    )}
                  </td>
                  {product === "CNC" ? (
                    <td className="tnum px-3 py-2.5 text-right">
                      {mark ? formatPaise(mark.investedPaise) : "—"}
                    </td>
                  ) : null}
                  <td
                    className={cx(
                      "tnum px-3 py-2.5 text-right",
                      mark ? pnlTone(mark.unrealisedGrossPaise) : "text-muted",
                    )}
                  >
                    {mark ? (
                      <>
                        <div>
                          {formatSignedPaise(mark.unrealisedGrossPaise)}
                        </div>
                        <div className="text-[10px]">
                          {pct(mark.unrealisedPct)}
                          {mark.dayChangePaise !== null
                            ? ` · day ${formatSignedPaise(mark.dayChangePaise)}`
                            : ""}
                        </div>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td
                    className={cx(
                      "tnum px-3 py-2.5 text-right",
                      mark ? pnlTone(mark.netIfClosedNowPaise) : "text-muted",
                    )}
                  >
                    {mark ? (
                      <>
                        <div className="font-medium">
                          {formatSignedPaise(mark.netIfClosedNowPaise)}
                        </div>
                        <div className="text-[10px] text-muted">
                          charges {formatPaise(mark.totalChargesIfClosedPaise)}
                          {dpAlreadyChargedToday ? " · DP paid today" : ""}
                        </div>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <span className="inline-flex items-center gap-1.5">
                      <ChartLink
                        instrumentId={instrument.id}
                        symbol={instrument.symbol}
                      />
                      <TradeLauncher
                        variant="close"
                        instrument={{
                          id: instrument.id,
                          symbol: instrument.symbol,
                          exchange: instrument.exchange as Exchange,
                          companyName: instrument.companyName,
                          cnc: tradeable.cnc,
                          mis: tradeable.mis,
                          reason: tradeable.reason,
                        }}
                        quote={quote}
                        rates={rates}
                        cashPaise={cashPaise}
                        held={{
                          CNC: product === "CNC" ? position.quantity : 0,
                          MIS: product === "MIS" ? position.quantity : 0,
                        }}
                        dpAlreadyChargedToday={dpAlreadyChargedToday}
                        acceptsOrders={acceptsOrders}
                        sessionLabel={session}
                        nextOpen={nextOpen}
                        now={now}
                        initialProduct={product}
                        initialQuantity={position.quantity}
                        action={action}
                      />
                    </span>
                  </td>
                </tr>
              );
            },
          )}
        </tbody>
        {rows.length > 1 ? (
          <tfoot>
            <tr className="border-t border-line text-xs">
              <td className="px-4 py-2 font-medium text-muted">
                Total{totals.complete ? "" : " (priced rows only)"}
              </td>
              <td></td>
              <td></td>
              <td></td>
              {product === "CNC" ? (
                <td className="tnum px-3 py-2 text-right">
                  {formatPaise(totals.investedPaise)}
                </td>
              ) : null}
              <td
                className={cx(
                  "tnum px-3 py-2 text-right",
                  pnlTone(totals.unrealisedGrossPaise),
                )}
              >
                {formatSignedPaise(totals.unrealisedGrossPaise)}
              </td>
              <td
                className={cx(
                  "tnum px-3 py-2 text-right font-medium",
                  pnlTone(totals.netIfClosedNowPaise),
                )}
              >
                {formatSignedPaise(totals.netIfClosedNowPaise)}
              </td>
              <td></td>
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
