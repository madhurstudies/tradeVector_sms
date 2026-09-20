import type { Metadata } from 'next';

import { ChargeCalculator, parseCalcInput } from '@/components/dev/charge-calculator';
import { ConfirmForm } from '@/components/dev/confirm-form';
import { Badge, Button, Card, cx } from '@/components/ui/primitives';
import { ZERODHA_DEFAULTS, getActiveRates } from '@/lib/charges';
import { SEED_USERS } from '@/lib/db/seed-data';
import { inspectUser, type InspectReport } from '@/lib/dev/inspect';
import {
  FEATURE_LABELS,
  focusScenarios,
  scenariosByFeature,
  type Scenario,
} from '@/lib/dev/scenarios';
import { getDevState } from '@/lib/dev/state';
import { getMarketClock, sessionLabel } from '@/lib/market';
import { formatPaise, formatPaiseBare, formatSignedPaise, fromDb, paise } from '@/lib/money';
import { formatIST } from '@/lib/time';
import { TIME_PRESETS } from '@/lib/time/presets';

import {
  automateAction,
  advanceClockAction,
  applyScenarioAction,
  clearStateAction,
  depositAction,
  resetDbAction,
  setClockAction,
  setPriceAction,
  setProviderAction,
  setUserAction,
} from './actions';

export const metadata: Metadata = { title: 'Dev tools' };

// The gate in layout.tsx must run per request, and every number here is live
// state — nothing is worth prerendering.
export const dynamic = 'force-dynamic';

const PRESET_LABELS: Record<keyof typeof TIME_PRESETS, string> = {
  preOpen: 'pre-open',
  justOpened: 'open',
  midSession: 'mid',
  beforeSquareoff: '15:18',
  duringSquareoff: '15:22',
  afterClose: 'closed',
  weekend: 'weekend',
  holiday: 'holiday',
};

type Search = Record<string, string | string[] | undefined>;

export default async function DevPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const error = typeof sp.error === 'string' ? sp.error : null;
  const notice = typeof sp.notice === 'string' ? sp.notice : null;

  const state = getDevState();
  const marketClock = await getMarketClock();
  const now = marketClock.now();
  const session = marketClock.session(now);
  const inspect = state.user ? await inspectUser(state.user).catch(() => null) : null;

  // Charge calculator runs on the dev user's real profile when there is one,
  // so a profile edit shows up here; otherwise Zerodha defaults.
  const calcInput = parseCalcInput(sp);
  const rates = inspect ? await getActiveRates(inspect.user.id).catch(() => ZERODHA_DEFAULTS) : ZERODHA_DEFAULTS;
  const ratesLabel = inspect ? `${inspect.user.email} profile v${rates.profileVersion}` : 'Zerodha defaults';

  return (
    <div className="flex flex-col gap-5">
      {error ? <Flash tone="error">{error}</Flash> : null}
      {notice ? <Flash tone="ok">{notice}</Flash> : null}

      {/* ── Controls ─────────────────────────────────────────────────── */}
      <Card
        title="World"
        action={
          <div className="flex items-center gap-2">
            <form action={clearStateAction}>
              <SmallButton>clear state</SmallButton>
            </form>
            <ConfirmForm
              action={resetDbAction}
              message="Wipe every is_seed_data row and reseed the dev database? Real (non-seed) rows are untouched, but the seed guard will refuse if any exist."
            >
              <SmallButton tone="danger">reset db</SmallButton>
            </ConfirmForm>
          </div>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          {/* Clock */}
          <div className="flex flex-col gap-2">
            <Row label="Clock">
              <span className="tnum text-sm">{formatIST(now)}</span>
              <Badge tone={session === 'NORMAL' ? 'open' : session === 'SQUAREOFF_WINDOW' ? 'warn' : 'neutral'}>
                {sessionLabel(session)}
              </Badge>
              <span className="text-[11px] text-muted">
                {state.fixedTime ? 'frozen' : 'system time'}
              </span>
            </Row>
            <form action={setClockAction} className="flex flex-wrap gap-1">
              {(Object.keys(TIME_PRESETS) as Array<keyof typeof TIME_PRESETS>).map((k) => (
                <SmallButton key={k} name="time" value={k}>
                  {PRESET_LABELS[k]}
                </SmallButton>
              ))}
              <SmallButton name="time" value="system" tone="ghost">
                system
              </SmallButton>
            </form>
            <form action={advanceClockAction} className="flex flex-wrap gap-1">
              <span className="self-center text-[11px] text-muted">advance</span>
              <SmallButton name="minutes" value="1">+1m</SmallButton>
              <SmallButton name="minutes" value="15">+15m</SmallButton>
              <SmallButton name="minutes" value="60">+1h</SmallButton>
              <SmallButton name="minutes" value="next-day">next trading day</SmallButton>
            </form>
            <form action={automateAction} className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-muted">jobs</span>
              <SmallButton title="Run what the 11:35 / 15:40 job runs, at this clock, on the fixture bars: stops, targets, resting limits, the 15:20 square-off, corporate actions — for every user">
                run automation now
              </SmallButton>
            </form>
          </div>

          {/* User + funds */}
          <div className="flex flex-col gap-2">
            <form action={setUserAction} className="flex flex-wrap items-center gap-2">
              <span className="w-12 text-[11px] text-muted">User</span>
              <select
                name="email"
                defaultValue={state.user ?? 'none'}
                className="h-7 rounded-sm border border-line bg-bg px-2 text-xs"
              >
                <option value="none">— none (real login) —</option>
                {SEED_USERS.map((u) => (
                  <option key={u.email} value={u.email}>
                    {u.email} · {u.note}
                  </option>
                ))}
              </select>
              <SmallButton>switch</SmallButton>
            </form>

            <Row label="Data">
              <Badge tone={state.provider === 'fixture' ? 'open' : 'neutral'}>
                {state.provider}
              </Badge>
              <form action={setProviderAction} className="flex items-center gap-1">
                <SmallButton name="provider" value={state.provider === 'fixture' ? 'yahoo' : 'fixture'}>
                  switch to {state.provider === 'fixture' ? 'yahoo' : 'fixture'}
                </SmallButton>
              </form>
              <span className="text-[11px] text-muted">
                {state.provider === 'fixture'
                  ? 'prices from the table below, quoteTime = now − 15 min'
                  : state.provider === 'yahoo'
                    ? 'real delayed quotes from Yahoo, cached in price_cache — the watchlist shows them'
                    : 'replay is month 2; behaves as fixture'}
              </span>
            </Row>

            {inspect ? (
              <form action={depositAction} className="flex flex-wrap items-center gap-2">
                <span className="w-12 text-[11px] text-muted">Cash</span>
                <span className="tnum text-sm">{formatPaise(inspect.summary.cashPaise)}</span>
                <SmallButton name="rupees" value="100000">+₹1,00,000</SmallButton>
                <SmallButton name="rupees" value="500">+₹500</SmallButton>
                <input
                  name="rupees"
                  placeholder="₹"
                  inputMode="decimal"
                  className="tnum h-7 w-24 rounded-sm border border-line bg-bg px-2 text-xs"
                />
                <SmallButton>deposit</SmallButton>
              </form>
            ) : (
              <Row label="Cash">
                <span className="text-[11px] text-muted">pick a dev user to see funds</span>
              </Row>
            )}
          </div>
        </div>
      </Card>

      {/* ── Now testing ──────────────────────────────────────────────── */}
      <Card title={`Now testing${state.scenario ? ` · active: ${state.scenario}` : ''}`}>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {focusScenarios().map((s) => (
            <ScenarioCard key={s.id} scenario={s} active={state.scenario === s.id} />
          ))}
        </div>
      </Card>

      {/* ── Prices ───────────────────────────────────────────────────── */}
      <Card title="Prices (fixture)">
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] text-muted uppercase">
                <th className="px-4 py-2 font-medium">Symbol</th>
                <th className="px-4 py-2 text-right font-medium">LTP</th>
                <th className="px-4 py-2 text-right font-medium">Prev close</th>
                <th className="px-4 py-2 text-right font-medium">Change</th>
                <th className="px-4 py-2 font-medium">Move</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(state.quotes)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([symbol, q]) => {
                  const ltp = paise(q.ltpPaise);
                  const prev = paise(q.prevClosePaise);
                  const change = ltp - prev;
                  const pct = prev ? ((change / prev) * 100).toFixed(2) : '0.00';
                  return (
                    <tr key={symbol} className="border-b border-line/60 last:border-0">
                      <td className="px-4 py-1.5 font-medium">{symbol}</td>
                      <td className="tnum px-4 py-1.5 text-right">{formatPaiseBare(ltp)}</td>
                      <td className="tnum px-4 py-1.5 text-right text-muted">
                        {formatPaiseBare(prev)}
                      </td>
                      <td
                        className={cx(
                          'tnum px-4 py-1.5 text-right',
                          change > 0 ? 'text-profit' : change < 0 ? 'text-loss' : 'text-muted',
                        )}
                      >
                        {change === 0 ? '—' : `${formatSignedPaise(paise(change))} (${pct}%)`}
                      </td>
                      <td className="px-4 py-1.5">
                        <form action={setPriceAction} className="flex flex-wrap items-center gap-1">
                          <input type="hidden" name="symbol" value={symbol} />
                          <SmallButton name="bps" value="-200">−2%</SmallButton>
                          <SmallButton name="bps" value="-50">−0.5%</SmallButton>
                          <SmallButton name="bps" value="50">+0.5%</SmallButton>
                          <SmallButton name="bps" value="200">+2%</SmallButton>
                          <input
                            name="rupees"
                            placeholder={formatPaiseBare(ltp)}
                            inputMode="decimal"
                            className="tnum h-7 w-24 rounded-sm border border-line bg-bg px-2 text-xs"
                          />
                          <SmallButton>set</SmallButton>
                        </form>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ── Charge calculator ────────────────────────────────────────── */}
      <Card title="Charge calculator (lib/charges) — compare with zerodha.com/brokerage-calculator">
        <ChargeCalculator
          input={calcInput}
          rates={rates}
          cashPaise={inspect ? inspect.summary.cashPaise : null}
          ratesLabel={ratesLabel}
        />
      </Card>

      {/* ── Inspect ──────────────────────────────────────────────────── */}
      <Card title={inspect ? `Inspect · ${inspect.user.email}` : 'Inspect'}>
        {inspect ? <Inspect report={inspect} /> : (
          <p className="text-xs text-muted">Pick a dev user to see what the backend has written for them.</p>
        )}
      </Card>

      {/* ── All scenarios ────────────────────────────────────────────── */}
      <Card title="All scenarios (Appendix D §D.9)">
        <div className="flex flex-col gap-5">
          {[...scenariosByFeature().entries()].map(([feature, list]) => (
            <section key={feature}>
              <h3 className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">
                {FEATURE_LABELS[feature]}{' '}
                <span className="font-normal normal-case">
                  · {list.filter((s) => s.status === 'ready').length}/{list.length} ready
                </span>
              </h3>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {list.map((s) => (
                  <ScenarioCard key={s.id} scenario={s} active={state.scenario === s.id} compact />
                ))}
              </div>
            </section>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ── Pieces ────────────────────────────────────────────────────────────────

function Flash({ tone, children }: { tone: 'error' | 'ok'; children: React.ReactNode }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx(
        'rounded-sm border px-3 py-2 text-xs',
        tone === 'error' ? 'border-loss/40 bg-loss/10 text-loss' : 'border-profit/40 bg-profit/10 text-profit',
      )}
    >
      {children}
    </p>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-12 text-[11px] text-muted">{label}</span>
      {children}
    </div>
  );
}

function SmallButton({
  tone = 'ghost',
  className,
  ...props
}: React.ComponentProps<'button'> & { tone?: 'ghost' | 'primary' | 'danger' }) {
  return (
    <Button
      {...props}
      variant={tone}
      className={cx('h-7 px-2 text-[11px]', className)}
    />
  );
}

function ScenarioCard({
  scenario: s,
  active,
  compact = false,
}: {
  scenario: Scenario;
  active: boolean;
  compact?: boolean;
}) {
  const ready = s.status === 'ready';
  return (
    <div
      className={cx(
        'flex flex-col gap-2 rounded-sm border p-3',
        active ? 'border-buy' : 'border-line',
        !ready && 'opacity-60',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium">{s.title}</p>
          <p className="text-[11px] text-muted">{s.description}</p>
        </div>
        <Badge tone={ready ? 'neutral' : 'warn'}>{ready ? `wk ${s.week}` : `wk ${s.week} · not built`}</Badge>
      </div>

      {!compact || active ? (
        <ul className="flex flex-col gap-0.5 text-[11px] text-muted">
          {s.expect.map((e) => (
            <li key={e} className="flex gap-1.5">
              <span aria-hidden>☐</span>
              <span>{e}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <code className="text-[11px] text-muted">{s.route}</code>
        <form action={applyScenarioAction}>
          <input type="hidden" name="id" value={s.id} />
          <SmallButton tone="primary" disabled={!ready}>
            {active ? 'Test again' : 'Test now'}
          </SmallButton>
        </form>
      </div>
    </div>
  );
}

function Inspect({ report: r }: { report: InspectReport }) {
  const s = r.summary;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Cash" value={formatPaise(s.cashPaise)} />
        <Stat label="Net realised" value={formatSignedPaise(s.realisedPnlPaise)} />
        <Stat label="Charges paid" value={formatPaise(s.totalChargesPaise)} />
        <Stat label="Trades" value={String(s.tradeCount)} />
        <Stat label="Open MIS" value={String(s.openPositions)} />
        <Stat label="Holdings" value={String(s.openHoldings)} />
      </div>

      <Section title={`Ledger (${r.ledger.length})`} open>
        <Table
          head={['When', 'Type', 'Description', 'Amount', 'Balance']}
          rows={r.ledger.map((e) => {
            const amt = fromDb(e.amountPaise);
            return [
              formatIST(e.createdAt, { seconds: false }),
              e.entryType,
              e.description ?? '—',
              <span key="a" className={amt < 0 ? 'text-loss' : 'text-profit'}>{formatSignedPaise(amt)}</span>,
              formatPaise(fromDb(e.balanceAfter)),
            ];
          })}
          align={[false, false, false, true, true]}
        />
      </Section>

      <Section title={`Orders (${r.orders.length})`}>
        <Table
          head={['Placed', 'Symbol', 'Side', 'Product', 'Type', 'Qty', 'Status']}
          rows={r.orders.map((o) => [
            formatIST(o.placedAt, { seconds: false }), o.symbol, o.side, o.product, o.orderType, String(o.quantity), o.status,
          ])}
          align={[false, false, false, false, false, true, false]}
          empty="No orders yet — the order path lands in week 3."
        />
      </Section>

      <Section title={`Trades (${r.trades.length})`}>
        <Table
          head={['Executed', 'Symbol', 'Side', 'Qty', 'Fill', 'Turnover', 'Charges']}
          rows={r.trades.map((t) => [
            formatIST(t.executedAt, { seconds: false }), t.symbol, t.side, String(t.quantity),
            formatPaiseBare(fromDb(t.fillPricePaise)), formatPaise(fromDb(t.turnoverPaise)),
            t.breakdown ? formatPaise(fromDb(t.breakdown.totalPaise)) : '—',
          ])}
          align={[false, false, false, true, true, true, true]}
          empty="No trades yet."
        />
      </Section>

      <Section title={`Open positions (${r.positions.length})`}>
        <Table
          head={['Opened', 'Symbol', 'Product', 'Qty', 'Avg entry', 'Planned SL', 'Planned target']}
          rows={r.positions.map((p) => [
            formatIST(p.openedAt, { seconds: false }), p.symbol, p.product, String(p.quantity),
            formatPaiseBare(fromDb(p.avgEntryPaise)),
            p.plannedSlPaise == null ? '—' : formatPaiseBare(fromDb(p.plannedSlPaise)),
            p.plannedTargetPaise == null ? '—' : formatPaiseBare(fromDb(p.plannedTargetPaise)),
          ])}
          align={[false, false, false, true, true, true, true]}
          empty="No open positions."
        />
      </Section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-[11px] text-muted">{label}</span>
      <span className="tnum text-sm font-medium">{value}</span>
    </div>
  );
}

function Section({ title, open = false, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group rounded-sm border border-line">
      <summary className="cursor-pointer select-none px-3 py-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
        {title}
      </summary>
      <div className="border-t border-line">{children}</div>
    </details>
  );
}

function Table({
  head,
  rows,
  align,
  empty = 'Nothing here.',
}: {
  head: string[];
  rows: React.ReactNode[][];
  align: boolean[];
  empty?: string;
}) {
  if (rows.length === 0) return <p className="px-3 py-3 text-xs text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-xs">
        <thead>
          <tr className="text-left text-[11px] text-muted">
            {head.map((h, i) => (
              <th key={h} className={cx('px-3 py-1.5 font-medium', align[i] && 'text-right')}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, ri) => (
            <tr key={ri} className="border-t border-line/60">
              {cells.map((c, ci) => (
                <td key={ci} className={cx('tnum px-3 py-1.5 whitespace-nowrap', align[ci] && 'text-right')}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
