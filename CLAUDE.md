# TradeVector

Stock market simulator for NSE/BSE equity. Cost-honest paper trading — the point
is measuring prediction accuracy net of real Indian brokerage charges.

## Where things are

Read the specific section a task needs. Do NOT load whole documents by default.

Shorthand used below: **CHARTER** = `docs/tradeVector-project-charter.md`,
**COST** = `docs/tradeVector-appendix-C-cost-audit.md`,
**TESTING** = `docs/tradeVector-appendix-D-testing.md`,
**SPRINT** = `docs/tradeVector-30day-sprint-plan.md`.

| Topic | Location |
|---|---|
| Realism model, what we do and don't simulate | CHARTER §2 |
| Market data constraints, Yahoo delay | CHARTER §3 |
| Charge structure and rates | skill `indian-charges` |
| Order lifecycle, fill model, order types | CHARTER §5 |
| Corporate actions | CHARTER §6 |
| Market sessions, holidays, timezone | CHARTER §7 |
| Full database schema | CHARTER §9 (implemented in `lib/db/schema.ts`) |
| Money representation rules | CHARTER §10 (implemented in `lib/money.ts`) |
| Background jobs, cron design | COST §C.4 + `docs/deployment.md` §3 |
| UI spec, trade window layout | CHARTER §13 |
| PWA and responsive rules | CHARTER §14 |
| Analytics metric definitions | CHARTER §15 |
| Test strategy, seams, fixtures | TESTING |
| Settled tech choices | `docs/DECISIONS.md` |
| This week's scope | SPRINT §4 |
| What is built vs left, open questions | `docs/progress.md` — update in the same commit as the work |
| Neon/Vercel setup, free-tier limits, storage budget | `docs/deployment.md` |
| Vercel deploy steps, env-var scoping, region | `docs/vercel-deployment.md` |
| Dev tools: scenarios, price simulator, `/dev/api` | `docs/dev-tools.md` |
| Legal posture: data-source terms, sign-up policy, why rates never auto-update | `docs/legal.md` |
| Reference materials from the broker account, what each is for | `docs/reference-materials.md`, `reference/*.md` |
| Daily workflow, review discipline | `docs/operators-manual.md` |

## Commands

- Dev:            `npm run dev`
- Dev (market open, replay data): `npm run dev:market`
- Verify:         `npm run verify`  (typecheck + lint + unit tests — offline, <10 s)
- Verify + DB:    `npm run verify:full`  (adds integration tests against the Neon `test` branch — run before committing anything that touches the database)
- Test only:      `npm run test` (all) · `npm run test:unit` · `npm run test:integration`
- End to end:     `npm run test:e2e`  (Playwright + Chromium, real browser against `next dev` on :3100 and the Neon `test` branch; ~1 min; not in CI — run before a release)
- Reset local DB: `npm run db:reset`
- Migrate:        `npx drizzle-kit push`
- Backup prod:    `npm run db:snapshot -- production`  (neonctl fetches the URL; never paste it)

## Non-negotiable rules

- IMPORTANT: All money is `BIGINT` paise. Never float, never `Number` for money.
  Use the `Paise` branded type and helpers in `lib/money.ts`. The linter
  rejects `*`, `/`, `%`, `Math.round` and `as Paise` on anything named `*Paise`
  outside that file (`tests/unit/lint-money.test.ts` proves it fires).
- IMPORTANT: `new Date()` and `Date.now()` are banned outside `lib/time/clock.ts`.
  All time comes from the injected `Clock`. Market-hours logic uses `MarketClock`.
- IMPORTANT: `orders`, `trades`, and `ledger_entries` are APPEND ONLY.
  Never write an UPDATE against them. Corrections are new reversal rows.
- All market data goes through the `QuoteProvider` interface in
  `lib/market/provider.ts`. Never call Yahoo directly. Tests use `FixtureProvider`.
- Timestamps stored UTC, rendered IST. Trading-day logic uses IST calendar days.
- Charge calculations live in `lib/charges/`. Pure functions, no I/O, no DB.
  Any change must pass `lib/charges/__tests__/reference-cases.ts`.

## Platform constraints

- Long-running or loop-fetching work belongs in `scripts/jobs/` and runs via
  GitHub Actions, NOT in an API route. Reason: job code stays version-controlled
  with the schema, runs identically locally, and costs zero Vercel invocations.
  (Note: the "10-second Hobby timeout" in COST §C.4 is out of date — Vercel
  documents 300s for Hobby with Fluid compute, on by default for new projects.
  See `docs/deployment.md` §7.1. The jobs-in-Actions rule still stands.)
- Neon Free caps compute at 100 CU-hours/month and storage at 0.5 GB.
  Never add a keepalive that pings more often than a few times a day — an
  always-on compute exhausts the month's budget in ~16 days. Never poll quotes
  when the market is closed or the tab is hidden. See `docs/deployment.md` §4.
- Analytics read from a precomputed cache table. Never aggregate across the
  full trades table on request.
- All jobs must be idempotent — safe to run twice.
- Charge rates and holidays never update themselves. `rates-watch.yml` alerts
  on drift; a human changes the default, bumps the profile version, re-runs
  the reference cases. Reason: every trade snapshots its rates (CHARTER §4.3).
- Production registration is closed unless `SIGNUP_INVITE_CODE` is set
  (`signupPolicy()` in `lib/env.ts`). Never open it: CHARTER §3 and `docs/legal.md`.

## Domain gotchas

- DP charge is per scrip per DAY, not per trade. Two sells of the same scrip
  on one day = one charge.
- Yahoo's NSE quotes are near-live (measured: seconds behind the clock), but
  the feed has no SLA. Always show the quote timestamp and age; the DELAYED
  badge is age-gated (`isDelayed`, > 120 s) — never hard-code it, never hide
  the time. `price_cache` is 5 s during the session: the floor of
  Settings → Live prices (`lib/market/refresh.ts`). Refresh ticks come from
  `<AutoRefresh>` on price pages only, never while the market is shut or the
  tab is hidden; an open trade window follows its launcher's fresh props
  through `useSyncTradeWindow`.
- Intraday brokerage is `min(0.03% of turnover, ₹20)` — the cap, not a flat fee.
- STT: delivery 0.1% both sides; intraday 0.025% sell side only.
- Stamp duty is buy side only.
- STT and stamp duty are rounded to the nearest RUPEE (contract-note rule;
  Zerodha's calculator does the same). Everything else to the paisa.
- NSE charges IPFT (₹10/crore) on top of its transaction charge; BSE does not.
  It is its own profile rate and its own rounding, shown inside the exchange line.
- The charge authority is Zerodha's calculator source, not the charter's
  prose: `lib/charges/__tests__/reference-cases.ts` header explains.
- Fills: LTP ± slippage, then rounded onto the scrip's tick AGAINST the
  trader (buys up, sells down) — `lib/trading/fill.ts`. Charges are on the
  fill turnover, never the LTP.
- The trade window and the server must show/write the same numbers: both
  call `buildOrderPreview()` in `lib/trading/preview.ts`. Never compute a
  charge in a component.
- Positions/Holdings numbers come from `markPosition()` in `lib/trading/mark.ts`
  (gross P&L and "net if closed now" side by side). Never compute P&L in a
  component.
- Charge profiles are versioned: never UPDATE a rate on an existing row; use
  `createProfileVersion()` in `lib/charges/profile.ts`.
- `placeMarketOrder()` in `lib/trading/place-order.ts` is the ONLY write path
  for orders/trades/positions/charge_breakdowns and the trade ledger rows.
  v0.1: market orders, SELL closes an existing position, MIS is 1×.
  Account-caused refusals become REJECTED rows; others write nothing.
- Outside 09:15–15:30 the window QUEUES (`lib/trading/queue-order.ts`,
  table `queued_orders` — a request, not history, so it may be updated).
  The fill job (`scripts/jobs/fill-queued-orders.ts`, 09:35 + 10:35 IST)
  calls `placeMarketOrder` with `queued` set and the session's OPEN price;
  the queue row resolves inside that transaction. Never fill a queued order
  at the LTP.
- The chart stores nothing: bars are fetched per timeframe from the provider
  (`getCandles`) with a short in-memory cache (`lib/chart/candle-cache.ts`),
  markers come from `trades` (`lib/chart/markers.ts`). No candle tables — the
  0.5 GB cap. The bid/ask in the window is `modelledBook()`, and says so.
- The resting things — a position's stop/target, a LIMIT order, the 15:20
  square-off — are decided on BARS (`lib/trading/triggers.ts`, pure), never
  on the LTP at the moment a job ran: `lib/trading/automation.ts` walks bars
  from `positions.stops_checked_at` and fills through `placeMarketOrder`
  with `execution` set (bar start = quote time, `candle_reconstruct`).
  Stop = low touched, market fill at min(stop, open) with slippage; target =
  high touched, exact; both in a bar → the stop, unless the bar opened at
  the target. Square-off adds `squareoff_penalty_paise` (₹50 + GST) inside
  `total_paise`. Runs from `automation.yml` and from `<CheckOnLoad>` on
  every page during the session (per user, throttled) — GitHub cron on this
  repo runs hours late, so the on-load check is the mechanism.
- Corporate actions are global rows (scrip, type, ex-date), applied once on
  the ex-date to the shares **held before it** in every open position
  (`applyDueActions`: claimed first, under the cash lock; a post-ex-date buy
  is never rescaled, a dividend pays whoever held on the day). Every run
  records the provider's events first (`syncCorporateActions`); a scrip that
  gapped ≥ 25 % with nothing applied has its plan held until one is. A close
  allocates cost as `boughtTurnover − avg × remaining`, never from legs.
  Editing a plan goes through `updatePlanAction()` — the check runs first,
  then `updatePlan()` writes `order_modifications` and sets `sl_widened`;
  never UPDATE `planned_sl_paise` directly.

## Style

- TypeScript strict. No `any`.
- Server Actions over API routes unless an external caller needs it.
- Drizzle, not raw SQL, except in analytics queries.
- Tests: Vitest. Unit tests for pure logic, integration tests for DB paths.
  Tests must run offline with no market open, in under 10 seconds.

## Working agreement

- Write tests before implementation for anything touching money or time.
- Run `npm run verify` and iterate until green before saying a task is done.
- Show test output as evidence, don't just assert success.
- If a task isn't in SPRINT §4 for this week, ask before building it.
- A feature is done when its scenarios are in `lib/dev/scenarios.ts` with
  `status: 'ready'` (see `docs/dev-tools.md` §6). That registry is the
  executable form of TESTING §D.9 and is what "Test now" on `/dev` runs.
- `npm run audit` greps for invariant violations the linter cannot see
  (raw `new Date()`, UPDATEs against append-only tables, direct Yahoo calls,
  `any`). CI runs it on every push.
- IMPORTANT: Never `git push` on your own. Commit, then stop and ask for the
  green flag — the push (and anything that follows it: the production
  migration, the deploy, the jobs) happens only after the user says so.
- After every major push (a feature commit that reaches production), add an
  entry to `lib/changelog.ts` — the "What's new" page behind the footer link.
  Newest first, dated the day it reached production, written for the trader
  in plain words (what changed on the screen and in the rules), never file
  names or internals. Small fixes and docs-only pushes do not get one.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
