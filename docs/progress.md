# TradeVector — Progress

**The one place to see what is built and what is left.** Mirrors the sprint
plan (`docs/tradeVector-30day-sprint-plan.md` §2, §4, §7). Update it in the
same commit as the work; a row that is not here did not happen.

Legend: ✅ built and verified · 🔶 partial · ⬜ not started · ⏭ deferred (month 2+)

Last updated: **17 Sep 2026** (sprint day 4 of 30) — Weeks 1–4 complete, all 12 DoD items ticked; month-2 items shipped early: queued (after-hours) orders, modelled bid/ask + explainer, the chart, and now **the automation block** — limit orders, enforced stops / targets on bars, auto square-off with the penalty, corporate actions, plan edits

---

## 1. v0.1 scope (sprint §2)

| # | Feature | Status | Where | Verified by |
|---|---|---|---|---|
| 1 | **Charge engine, fully correct** | ✅ | `lib/charges/` | 48 unit tests incl. all 12 Appendix A cases, each equal to Zerodha's calculator **to the paisa** (verified against its source, `brokerage.js`); 9 integration tests (profile, DP per scrip per day); every preset re-rendered through `/dev` |
| 2 | Auth (email + password) | ✅ | `lib/auth/`, `app/(auth)/` | Register/login/logout; argon2id; JWT sessions; verified on production |
| 3 | Instrument search (NSE + BSE) | ✅ | `lib/market/instrument-master.ts`, `lib/db/queries/instruments.ts`, `scripts/jobs/sync-instruments.ts` | 7,596 instruments (NSE 2,571 EQ/BE/BZ + BSE 5,025) from the exchanges' public lists; weekly sync; ticker-prefix then company-name search, NSE first; trade-for-trade and non-tradeable groups labelled with the reason. 15 unit + 1 integration test |
| 4 | LTP fetch + cache, delayed badge | ✅ | `lib/market/yahoo.ts`, `lib/market/quotes.ts`, `components/quote-cell.tsx` | Yahoo `chart` endpoint (no crumb), prices in paise, `quoteTime` = exchange time; `price_cache` **5 s** live (row 27) / 6 h closed, stale row served if Yahoo fails; every price shows source time + age, and DELAYED once the feed is > 2 min behind (`isDelayed`; measured on production 17 Sep: Yahoo's NSE quote time trails the clock by seconds). 8 + 3 unit, 2 integration tests; live quote verified in the dev app |
| 5 | Watchlist | ✅ | `lib/db/queries/watchlist.ts`, `app/(app)/watchlist/` | add (idempotent) / remove (owner-scoped) / move; search with debounce; auto-refresh every 60 s only while live and visible. 1 integration test; scenario `watchlist-search` ready |
| 6 | Market order: buy / sell, CNC / MIS | ✅ | `lib/trading/`, `components/trade/`, `app/(app)/trade/actions.ts`, `app/(app)/orders/` | Charter §13 window from B/S on a watchlist row: live fill/charges/break-even from `buildOrderPreview` (the same function the server writes with), plan geometry + Risk:Reward, journal required. `placeMarketOrder` is one transaction (balance lock → order → journal → position → trade → charge snapshot → two ledger rows); refusals the account causes are kept as REJECTED rows with their reason. 28 unit (fill, input, preview, window render) + 12 integration tests (`orders.test.ts` incl. the rollback proof, `trade-action.test.ts` through the real action). Orders page lists every attempt |
| 7 | Positions + Holdings views | ✅ | `lib/trading/mark.ts`, `lib/trading/open-positions.ts`, `components/positions/positions-table.tsx`, `app/(app)/{positions,holdings}/` | Both screens mark every row to the cached LTP and show **two P&L columns**: the broker's (LTP − avg) × qty and "Net if closed now" — the lot sold at the LTP through the same fill/charge model an order uses, minus every charge already paid. Plan chips (SL/target with distance, breach badges), DP-paid-today, totals. MIS: square-off-window banner and a red "not squared off" state for positions left overnight. Dashboard cards list the same rows. 5 unit (`mark.test.ts`) + 2 integration (`positions.test.ts`); rendered in the dev app in five scenarios |
| 8 | Manual close → realised P&L net of charges | ✅ | `lib/trading/place-order.ts`, Sell/Close on the position rows | Sell/Close opens the trade window on SELL with the product and quantity prefilled and the **exit-side journal** (exit reason required, feeling now, mistakes, lesson). A full close writes the exit journal, completes the entry journal (`emotion_post`, `mistakes`, `lesson`), closes the position with `r_multiple`, `trade_style`, `holding_period_sec`, and P&L allocated from the position's own trades so the ledger reconciles to the paisa. DP once per scrip per day. `orders.test.ts` (week-3 gate, partial exit, journal), `trade-action.test.ts` |
| 9 | Funds: add / withdraw + ledger | ✅ | `lib/db/queries/funds.ts`, `app/(app)/funds/` | `withdraw()` with `FOR UPDATE`, no overdraft, signed ledger row; page with both forms and the append-only ledger. 4 + 1 integration tests; scenario `funds-add-withdraw` ready |
| 10 | Journal capture at entry | ✅ | `lib/trading/order-input.ts`, trade window | Thesis (≥ 10 chars) blocks BUY/SELL; setup tag, conviction 1–5, feeling, planned SL + target (geometry checked against the price, Risk:Reward live); `locked_at` set at placement; `planned_sl`, `planned_target`, `risk_per_share` on the position for R-multiples. Kept even on REJECTED attempts |
| 11 | Trade history table | ✅ | `app/(app)/orders/`, `lib/trading/history-filters.ts`, `lib/db/queries/orders.ts` | Filters by IST day range, symbol, product, side, status (URL params; malformed values are dropped, never an error); per-row expandable charge breakdown as snapshotted at the fill (reference LTP, slip, every line, profile version, quote/executed times) plus the journal incl. exit-side fields; header totals turnover and charges as % of turnover. 6 unit + 1 integration test; scenario `history-filters-breakdown` |
| 12 | CSV export | ✅ | `lib/export/`, `app/api/export/[dataset]/route.ts`, `app/(app)/export/` | `trades.csv`, `positions.csv`, `ledger.csv`, `journal.csv` — RFC 4180, CRLF, UTF-8 BOM, money as `1258.15`, IST timestamps in `*_ist` columns, formula-injection neutralised; session-gated route (401 without a session, never a redirect). 10 unit + 1 route-level integration test; scenario `export-csv` |
| 13 | Settings → charge profile + DP toggle | ✅ | `app/(app)/settings/charges/`, `lib/charges/profile-input.ts`, `createProfileVersion()` | Rates typed as the percentages the broker publishes, converted to bps by decimal shift (exact: 0.00297% → 0.297 bps); DP amount/GST/enabled, slippage; every save is a NEW profile version and the old one is deactivated, so earlier fills keep the version they snapshotted (tested end to end: v1 fill, edit, v2 fill, v1 row untouched). The page recomputes the charter's ₹82.72 reference round trip with the active profile. 7 unit + 2 integration tests; scenario `settings-charge-profile` |
| 14 | Dark / light theme | ✅ | `components/theme-toggle.tsx` | light / dark / system, no flash |
| 15 | Responsive to 380 px | ✅ | app shell, `components/trade/trade-window.tsx` | Bottom tab bar (7 tabs), watchlist rows wrap, trade window is a bottom sheet under `md`, tables scroll horizontally; header keeps to one line (theme toggle moves to Settings under `md`). Verified in headless Chromium at 380 × 700: dashboard, watchlist, holdings, the sell window. Still worth one look on your actual phone |
| 17 | **Queued (after-hours) orders** | ✅ | `lib/trading/queue-order.ts`, `queued_orders`, `scripts/jobs/fill-queued-orders.ts`, `components/orders/queued-orders.tsx` | Outside 09:15–15:30 the window queues instead of refusing: banner with the exact open it fills at, QUEUE BUY/SELL, estimates at the last price. The job (09:35 + 10:35 IST, and "Fill now" on the Orders page) fills at the session's opening price through `placeMarketOrder`, resolving the request in the same transaction; cancel until then; committed cash / shares counted; one-session validity with expiry; gap-through-funds becomes a REJECTED order. 6 unit (`nextOpen`) + 15 integration (`queued-orders.test.ts`: lifecycle, pre-open/weekend/holiday targeting, cash and share commitments, waiting for the feed, expiry, rejection at the open, plan gap, cancel race with rollback, two users one scrip with DP once) + 4 E2E; scenarios `order-queue-*` |
| 18 | Bid / ask in the window + explainer | ✅ | `modelledBook()` in `lib/trading/fill.ts`, `preview.book`, `/help/bid-ask`, `components/help/order-book-playground.tsx` | The Money block shows the modelled two-sided quote (bid = sell fill, ask = buy fill, spread), the side the order takes underlined, labelled "modelled" with a `?`. The explainer starts at a fruit stall, has an order book you can hover and send market orders through (`lib/trading/order-book-demo.ts`, pure), a glossary with examples, and says exactly what the simulator models. 2 + 6 unit, window render test, 1 E2E; scenario `bid-ask-modelled` |
| 19 | **Chart** | ✅ | `lib/chart/`, `lib/market/{timeframes,synthetic-candles}.ts`, `components/chart/`, `app/(app)/chart/`, `app/api/candles/[instrumentId]/` | TradingView Lightweight Charts™; 1m/5m/15m/1h/1D/1W/1M; candles, bars, line, area; volume; your fills as dots on the containing bar of every timeframe with a hover legend; price lines for average, SL, target; IST axis; light/dark; B/S in the header open the trade window; bars never stored (in-memory cache only). Chart tab, dashboard split with a draggable, remembered divider (stacks under `lg`), floating button bottom-right, chart icon on watchlist rows, search hits and position rows. 15 + 2 unit (Yahoo candle parsing on a captured 5-minute session, synthetic bar grid, marker snapping on every timeframe, cache), 2 integration (payload + route gating), 6 E2E with a zero-browser-error guard; scenarios `chart-*` |
| 20 | **Limit orders** | ✅ | `lib/trading/queue-order.ts` (LIMIT rests in `queued_orders`), `lib/trading/triggers.ts` `evaluateLimit` / `isMarketable`, `lib/trading/automation.ts` §2, window Type LMT | Rest for one session (today's until 15:30, or the next), decided on bars: the first bar whose low (buy) / high (sell) reaches the limit fills it at the limit, no slippage; a marketable limit fills at once at the better of limit and market fill; tick-aligned prices only; cancel until filled. `order-input.test.ts` (`checkLimit`), `triggers.test.ts`, `automation.test.ts` (resting fill dated from placement, marketable fill), `automation-scenarios.test.ts` (the ₹1,250 limit fills on the 10:13 bar); scenarios `order-limit-*` |
| 21 | **Stops and targets enforced (candle reconstruction)** | ✅ | `lib/trading/triggers.ts` (pure), `lib/trading/automation.ts` §3, `lib/market/candles.ts`, `execution` on `placeMarketOrder`, `positions.stops_checked_at` | The plan set at entry exits the position on the first bar that touches it — stop on the low (market fill at min(stop, open), slippage, tick), target on the high (exact), stop wins a shared bar unless it opened at the target; the walk resumes where it stopped, so a late run decides the same bar. Cursor rules fixed 19–20 Sep (DECISIONS): a queued fill's walk includes the opening bar, the bar in progress is walked but not consumed, a limit is never decided on a bar that ended before it was placed and fills at the limit in the bar it was placed in, a plan edit first judges the old plan then restarts the walk at the edit, an add-on's plan dates from the add-on, the position is re-read before judging and the cursor written compare-and-set, an overnight position gets today's one-minute bars, a stale automated exit writes no row. Exit rows are the rows a manual close writes: `SL_M` / `LIMIT` order, `candle_reconstruct`, `exit_reason`, the bar in the thesis. 12 unit (`triggers.test.ts`) + 13 integration (`automation.test.ts`: stop with slippage and ledger reconciliation, target exact, both-in-one-bar, gap through the stop + resume, queued fill's opening-bar dip, in-progress bar, lagging feed, plan added late, add-on plan, two runs racing, overnight on 1m, mid-bar limit; `trade-action.test.ts`: the edit that meets an executed stop) + 2 scenario-level (stop on the Wed 09:46 bar, target on the Tue 13:34 bar); scenarios `automation-stop-hit`, `automation-target-hit` |
| 22 | **Auto square-off with the penalty** | ✅ | `automation.ts` §4, `squareOffReference`, `charge_breakdowns.squareoff_penalty_paise`, `charge_profiles.squareoff_penalty_paise` | After 15:30 every open MIS position closes at the 15:20 bar's open with ₹50 + GST inside the trade's charges and named in the ledger; a missed day closes at *its* 15:20 next run; its stop / target are judged only on its own day's bars before 15:20 (fixed 19 Sep — a 15:25 touch used to exit as `SL_HIT` without the penalty); MIS cannot be opened from 15:20 and a resting MIS limit stops looking at 15:20 (20 Sep); the Positions page warns from 15:20 and explains. `automation.test.ts` (penalty inside net P&L and the ledger; overdue day; stop after 15:20 loses to the square-off), `automation-scenarios.test.ts` (ITC at ₹432.90, ₹86.94 charges incl. ₹59); scenario `automation-squareoff`; `positions-mis-not-squared-off` now shows the catch-up |
| 23 | **Corporate actions** | ✅ | `lib/trading/corporate-actions.ts`, `YahooProvider.getCorporateEvents` + `parseYahooEvents`, `/settings/corporate-actions`, `lib/trading/corporate-action-input.ts`, gap badge on position rows | Splits / dividends ingested from Yahoo's chart `events` for held scrips (a real 2-year RELIANCE capture in `tests/fixtures/yahoo/`), or entered by hand; applied once on the ex-date to the shares of every open position **held before the ex-date** (fixed 19 Sep: Yahoo's three-month backfill doubled a position bought post-split; an add-on bought on the ex-date keeps its count; the row is claimed first so two runs cannot credit a dividend twice; a bad row is skipped, never the run; a dividend reaches a holder who sold on the ex-date; every run — the in-session check and the queued fill too — records the provider's events first, once per scrip per day; when the feed has not listed it, the ≥ 25 % gap with nothing applied holds the plan until an action is recorded, and an exit for a position whose quantity changed under it is refused without a row (20 Sep)); a close after a split reconciles from the buy turnover; ≥ 25 % overnight gap with nothing on file → "gap — split?" badge. 5 + 5 unit (`corporate-actions.test.ts`, `corporate-action-input.test.ts`) + 8 integration (split + dividend + close; post-ex-date position untouched and 10 + 10 → 30; partial sell before a split; consolidation skipped; three concurrent runs, one credit; the in-session check records the day's split before judging; the unrecorded gap holds the plan, recorded-not-applied still holds it, applied lifts it; a queued SELL on the ex-date sells post-split shares; a dividend on shares sold that day; sold-and-rebought on the ex-date doubles only the old shares) + scenario-level (the 1:2 split → 100 @ ₹629.08, badge clears, ₹550 dividend); scenario `corporate-action-split` (now clocked Wed 16 Sep, the day after the seeded buy) |
| 24 | **Plan edits, recorded** | ✅ | `lib/trading/plan.ts`, `components/positions/plan-editor.tsx`, `order_modifications`, `positions.sl_widened` | "edit plan" on any position row: SL / target / reason; each change is a row against the entry order; lowering or removing the stop marks the position widened (shown on the row); the automation walks the new plan from the edit onward; `risk_per_share` stays the entry's, so R is never inflated by a trailed stop (fixed 19 Sep). `automation.test.ts` (modification rows, widening, plan re-evaluated from the edit, entry risk kept), scenario-level test; scenario `positions-plan-edit` |
| 25 | **In-session check on every page** | ✅ | `components/check-on-load.tsx`, `checkOnLoadAction` (throttled 45 s per user), `automation.yml` | Every page opened during the session runs the queued-order fill and the automation for the trader looking, then refreshes once if anything changed — the mechanism; the cron (11:35 / 13:35 / 15:40 / 16:10) is the backstop. Server throttle 40 s, 5 s under the client's 45 s (fixed 19 Sep: equal windows dropped half the checks); the check also runs on every soft navigation (20 Sep). Measured GitHub cron lag on this repo: ~5 h (deployment.md §3). From row 27 the live-price ticks re-run the check every 45 s while a tab is open, so a stop or a fill is on screen within a minute. Fixed 18 Sep: React dev mode ran the on-load effect twice, the second call was throttled and the first was cancelled — the fill happened but the page never refreshed (`queued-orders.spec.ts` "at 09:40 the next day" proved it). E2E `queued-orders.spec.ts`, `automation.spec.ts` (8 tests, every automation scenario in a real browser) |
| 26 | **Analytics (Charter §15)** | ✅ | `lib/analytics/compute.ts` (pure), `load.ts`, `cache.ts`, `/analytics`, nav tab | The one number (net expectancy per trade), edge (win rate, avg win / loss, expectancy in ₹ and R, profit factor, required win rate, max drawdown, max consecutive losses), cost (charges as % of gross and of turnover, DP, "fooled by charges": gross winners that were net losers, by style), behaviour (disposition ratio, stop and plan adherence, revenge trades within 30 min of a loss, overtrading correlation over ≥ 5 days, buckets by conviction / emotion / setup / exit reason / hour / weekday, mistakes), and the equity curve — all from closed positions, read from `analytics_cache` (computed once when missing, refreshed after every close and by Recompute). `analytics.test.ts` unit (every metric on a hand-built book) + integration (the cache round trip); E2E in `automation.spec.ts` |
| 27 | **Live prices, no reload** | ✅ | `components/auto-refresh.tsx`, `lib/market/refresh.ts`, `components/settings/refresh-select.tsx`, `useSyncTradeWindow` in `trade-window-host.tsx`, `CACHE_TTL_OPEN_MS` / `CANDLE_TTL_LIVE_MS` = 5 s | Settings → Live prices: every 5 / 10 / 15 (default) / 30 / 60 / 300 s or off, per browser like the theme. Each tick re-renders the server components (watchlist, holdings, positions, orders, dashboard, chart page — the quote cells, P&L and the chart header), an open trade window takes its launcher's fresh props (LTP, fill, charges re-priced) and keeps its side / product / qty, the chart re-fetches its bars; every 45 s a tick first runs the bookkeeping check. Only while the market is live and the tab is visible. 5 s is the floor: the quote cache TTL, one Vercel invocation per tick (~100k a month for a tab open all session — inside the 1M Hobby budget), one Yahoo call per stale scrip. `refresh-pref.test.ts` (parsing, the floor, the DELAYED threshold, the two throttle windows), E2E `live-prices.spec.ts` (the setting persists; at 5 s a watchlist row, the open window and the chart header follow a price change with no reload; off means off) |
| 16 | PWA installable | ✅ | `app/manifest.ts`, `public/sw.js`, `components/pwa/register-sw.tsx`, `app/offline/`, `app/favicon.ico`, `app/icon.png` | Service worker registered in production builds only: hashed static assets cache-first, navigations network-first with `/offline` as the fallback, `/api` `/dev` and non-GET never cached. Loading skeleton, in-shell error boundary, not-found. Real multi-size `favicon.ico` + 192 px `icon.png`, both outside the auth gate (a tab icon that redirects to /login is no icon). `service-worker.test.ts` parses the worker and pins its routing rules. **Install prompt not exercised on a device** |
| 17 | Deployed on Vercel + Neon | ✅ | `tradevector-rosy.vercel.app` | Singapore ↔ Singapore, 10 ms warm; `/api/health` ok |

**Not in the sprint scope, built because the plan's foundations needed it:**

| Feature | Status | Where |
|---|---|---|
| Full Charter §9 schema (19 tables, deferred columns included) | ✅ | `lib/db/schema.ts` |
| `Paise` money type + helpers, lint bans on raw `new Date()` **and raw money arithmetic** | ✅ | `lib/money.ts`, `eslint.config.mjs`, `tests/unit/lint-money.test.ts` |
| `Clock` / `FixedClock` / `ScaledClock`, IST calendar, `MarketClock` + holiday list verified against the exchange calendar, synced by seed + housekeeping | ✅ | `lib/time/`, `lib/market/market-clock.ts`, `lib/market/holidays.ts` |
| Dev seams: `TV_DEV_USER`, `TV_FIXED_TIME`, `TV_PROVIDER`; production guards | ✅ | `lib/env.ts` |
| Seed catalogue (4 users, 8 instruments, 2026 holidays) | ✅ | `lib/db/seed.ts` |
| Dev tools: `/dev` scenario runner, price simulator, inspect panel, charge calculator, JSON API | ✅ | `app/dev/`, `lib/dev/` |
| GitHub Actions: CI, pre-market keepalive, weekly housekeeping | ✅ | `.github/workflows/` |
| Health endpoint with seed-leak assertion | ✅ | `app/api/health/route.ts` |
| Legal controls: production sign-up closed by default (invite code), disclaimer on every page, weekly `rates-watch` that alerts on published-rate or holiday drift | ✅ | `lib/env.ts` `signupPolicy()`, `components/disclaimer.tsx`, `scripts/jobs/rates-watch.ts`, `docs/legal.md` |

---

## 2. Day by day (sprint §4)

### Week 1 · Foundations — milestone: a correct brokerage calculator with no UI

| Day | Task | Status | Notes |
|---|---|---|---|
| Mon 14 | Repo, Next + TS + Tailwind + Drizzle, push, deploy an empty page | ✅ | Deployed a full app, not an empty page |
| Tue 15 | `lib/money.ts`, tests, **ESLint rule banning raw money arithmetic** | ✅ | `money.ts` Mon; the lint rule Tue — `*`, `/`, `%`, `Math.round`, `parseFloat`, `toFixed` on a `*Paise` name and `as Paise` are errors outside `lib/money.ts`. Found and fixed 7 sites. `tests/unit/lint-money.test.ts` runs the real config against snippets |
| Wed 16 | **Write the 12 charge reference cases by hand, verify against Zerodha's calculator** | ✅ | Done Tue. Verified against the calculator's **source** (`zerodha.com/static/js/brokerage.js`) rather than its UI: three rules differed from the charter's prose — STT and stamp duty round to the rupee, NSE adds IPFT. Engine changed; every case now matches to the paisa; `reference-cases.ts` header has the transcription |
| Thu 17 | Charge engine implementation | ✅ | Done Tue, ahead of schedule |
| Sat 19 | Full schema in Drizzle, Neon project + `dev` branch, migrations | ✅ | Done Mon–Tue; `test` branch and `production` migrated too. Migration `0001` (`ipft_nse_bps`) applied to all three on Tue |
| Sun 20 | `Clock`, `MarketClock`, holiday seed, `QuoteProvider`, `FixtureProvider`, `npm run verify` | ✅ | Done Mon. Tue: holiday list checked against the exchange calendar — **6 of 17 dates were wrong or missing**; fixed, `syncHolidays()` now replaces the year on seed and housekeeping, unit test refuses weekend dates |

**Week 1 gate — `npm run verify` passes; engine returns ₹82.72 for the reference round trip:** ✅ **met exactly.** `verify:full` passes; `roundTrip()` returns ₹82.72 and net ₹917.28, line for line what Zerodha's calculator computes. **Week 1 is complete** (Tue 15, five days early).

### Week 2 · Data & identity — milestone: log in, search RELIANCE, see its price, add to watchlist

| Day | Task | Status | Notes |
|---|---|---|---|
| Mon 21 | Auth.js credentials, register + login pages, argon2id | ✅ | Done in week 1 |
| Tue 22 | Dev auto-login, `lib/env.ts` guards, dev banner | ✅ | Done in week 1, then superseded by the runtime dev tools |
| Wed 23 | Instrument master: NSE + BSE symbol list, seed script | ✅ | Done Wed 16. `sync-instruments.yml` weekly; dev branch holds 7,596 rows (2.1 MB). Found the seed's TATAMOTORS had become TMPV in the Nov 2025 demerger — Charter §6's "symbol change" in the wild; seed corrected |
| Thu 24 | `YahooProvider` + `price_cache` with TTL | ✅ | Done Wed 16. Yahoo's `regularMarketTime` for `.NS` tracks wall-clock during the session — **compare one LTP with Kite to learn the real lag** (§4) |
| Sat 26 | App shell, nav, theme, base components, search UI | ✅ | Done Wed 16 (shell/nav/theme were week 1) |
| Sun 27 | Watchlist add/remove/reorder, LTP with delayed badge, Funds page | ✅ | Done Wed 16 |

**Week 2 gate — log in, search a stock, see a price, add it to a watchlist, add ₹5,00,000 of virtual funds:** ✅ met on Wed 16 Sep, eleven days early. All four verified in the running app and by integration tests.

### Week 3 · Trading core — milestone: place an order, see the position, close it, see net P&L

| Day | Task | Status |
|---|---|---|
| Mon 28 | Trade window UI | ✅ Done Wed 16 Sep. `components/trade/trade-window.tsx` — Charter §13 layout: BUY/SELL, product (MIS greyed with the broker's reason on T2T), MKT (LMT/SL greyed: month 2), qty, DELAYED quote with source time + age. Bottom sheet under `md`, dialog above |
| Tue 29 | Live charge preview + break-even in the trade window | ✅ Done Wed 16. `lib/trading/preview.ts` — fill = LTP ± slippage rounded onto the scrip's tick against you (decisions 1, 3); charges on the fill turnover; TOTAL DEBIT / NET CREDIT; break-even on the same tick; "Short by …" before you submit; charges expanded the first 20 openings |
| Wed 30 | Journal fields in the trade window | ✅ Done Wed 16. Thesis required (button disabled until 10 chars), setup, feeling, conviction ●●●○○, SL/target with % and Risk:Reward |
| Thu 1 Oct | Order placement server action, atomic transaction, integration test | ✅ Done Wed 16. `placeMarketOrder` + `placeOrderAction`; `orders.test.ts` proves a crash before the ledger leaves zero rows; `trade-action.test.ts` drives the real server function |
| Sat 3 | Positions + Holdings views, unrealised P&L, close flow | ✅ Done Wed 16 Sep. Two P&L columns (gross and net-if-closed), plan chips, totals, Sell/Close per row into the prefilled window; MIS square-off and overnight warnings; dashboard cards |
| Sun 4 | Exit path: realised P&L net of charges, DP day-aggregation, ledger | ✅ Done Wed 16. Exit-side journal on the SELL window; full close completes the entry journal; seed users `holdings@local` / `intraday@local` hold positions placed through the real path. What is NOT here: auto square-off at 15:20 (decision 26 — the page shouts instead) |

**Week 3 gate — place a buy, see it in holdings, close it from there, net P&L matches a hand calculation:** ✅ met Wed 16 Sep, eighteen days early. Hand check for the `holdings-sell-net-pnl` scenario: 50 RELIANCE bought at ₹1,258.15 (₹74.35 charges), LTP ₹1,300 → sell fills ₹1,299.35, proceeds ₹64,967.50, exit charges ₹82.76 (STT ₹65, exchange ₹1.99, SEBI ₹0.06, GST ₹0.37, DP ₹15.34) → net **+₹1,902.89**; the Holdings row shows exactly that as "Net if closed now", and closing it moves cash by exactly that.

### Week 4 · Record & ship

| Day | Task | Status |
|---|---|---|
| Mon 5 | Trade history table | ✅ Done Wed 16 Sep. `/orders` is the history: filters + expandable breakdown + journal per row |
| Tue 6 | CSV export | ✅ Done Wed 16. Four files, tested to the byte; `/export` page |
| Wed 7 | Settings → charge profile editor, DP toggle, slippage | ✅ Done Wed 16. Versioned saves; `/settings` (account, theme) and `/settings/charges` |
| Thu 8 | Five headline numbers | ✅ Done Wed 16. Dashboard: total net P&L, total charges, charges as % of gross (with plain-English captions incl. "charges ate the whole profit"), win rate, trade count — `lib/trading/headline.ts`, 6 unit tests + the account summary asserted after a real round trip |
| Sat 10 | Responsive pass | ✅ Done Wed 16 Sep in headless Chromium at 380 px (header fixed to one line while at it) |
| Sun 11 | PWA service worker, empty/error/loading states | ✅ Done Wed 16. `public/sw.js` + `/offline`; `loading.tsx`, in-shell `error.tsx`, `not-found.tsx`; empty states on every list |

**Week 4 gate — history, export, theme, mobile, deployed:** ✅ met Wed 16 Sep.

### Month 2 · pulled forward (16 Sep)

| Item | Status |
|---|---|
| After-market (queued) orders, filled at the open by a job | ✅ Wed 16 Sep — rows 17 above; `docs/DECISIONS.md` change log |
| Bid / ask in the window, with a from-scratch explainer | ✅ Wed 16 Sep — modelled, and labelled as such (no order book in the feed) |
| The chart: timeframes, styles, your fills as dots, dashboard split, every way in | ✅ Wed 16 Sep — TradingView Lightweight Charts; nothing stored |
| Setup tags explained one by one on the trade-window help page | ✅ Wed 16 Sep — `lib/trading/setup-guide.ts`, tested to exist for every tag |
| Automated SL/TP + candle reconstruction; limit orders; auto square-off; corporate actions | ✅ Thu 17 Sep — rows 20–25 above; migration `0003_automation`; `docs/DECISIONS.md` change log (decisions 21, 25, 26 closed). Deferred: bracket orders, MIS leverage (23), T+1 (24) |
| Analytics from the journal (Charter §15) | ✅ Thu 17 Sep — row 26 |
| Live prices without a reload, with a per-user cadence | ✅ Fri 18 Sep — row 27; the DELAYED badge is now age-gated (open question 2 closed) |
| "What's new" — the footer link on every page opens `/changelog`, a plain-words changelog from `lib/changelog.ts` (one entry per release; the rule to add one after every major push is in CLAUDE.md) | ✅ Mon 21 Sep — `help-pages.spec.ts` (link → page → latest title), `setup-guide.test.ts` (dated, newest first) |
| Review of the 17–18 Sep block (money / time / UI, three refuters per finding), the survivors fixed; a second review of the fixes (time / money / concurrency) | ✅ Sat 19 – Sun 20 Sep — 7 + 12 + 5 + 1 money/time defects fixed (the third five from skeptics set on the fixes themselves; the last from the E2E suite — a check in flight while a split is applied sold half the position) with 22 new integration cases (`automation.test.ts`, `trade-action.test.ts`), 4 rows in `docs/DECISIONS.md`. Deferred, LOW, not defects in money: a plan price set on the ex-date morning before the split is on file is scaled like a pre-split one (the in-session check records the split first, so the window is the seconds before the first page load); R after a split with a pre-split partial sell mixes share units in its denominator; an MIS position overdue by more than four days is judged on 15m bars that straddle 15:20; `refreshAnalytics` is last-writer-wins between a job and a manual close in the same second; analytics `hadPlan` reads the current plan (a stop removed via edit drops out of the adherence denominator — the entry plan is on the order / first modification row); a marketable limit's `reference_ltp` / `slippage_cost` record the capped fill, not the LTP; `<CheckOnLoad>` with Live prices *Off* does not re-run on soft navigation once the layout rendered before 09:15 (any cadence self-heals); an open trade window synced from a Positions row's partial `held` after a cross-page navigation |

### Buffer · Launch — end to end in a real browser

`npm run test:e2e` (Playwright, headless Chromium, TESTING §D Layer 3) drives the whole loop through the actual UI against the Neon `test` branch: register and log in through the real forms → add ₹5,00,000 → search and add RELIANCE → **B** → the §13 numbers in the window (fill ₹1,258.15, charges ₹74.35, debit ₹62,981.85, Risk : Reward 1 : 1.84 from the fill) → BUY → holdings row and ledger → price to ₹1,300 → **Sell** from the row → exit journal → "Position closed — net P&L +₹1,902.89" → the five numbers, history with breakdown, CSV export, a charge-profile edit to v2. Five tests, ~1 minute. It found two bugs the other layers could not: the confirmation dialog vanished with its Holdings row after a full sell (the window is now hosted by the layout), and the header wrapped at 380 px.

### Buffer · Launch

| Day | Task | Status |
|---|---|---|
| Mon 12 | Deploy to production, env vars, smoke test | ✅ — **done 15 Sep** |
| Tue 13 | Create real account, add funds, log first trade, `pg_dump` backup | 🔶 — account created and funded on production (1 user, 3 fund transactions). `npm run db:snapshot -- production` run 16 Sep: 20 tables, 0 trades, 0 seed rows, 208 KB in `.snapshots/`. First trade waits for a market session |

---

## 3. Definition of done (sprint §7)

- [x] Deployed at a public URL over HTTPS
- [x] I can log in from my phone
- [x] I can search any NSE or BSE stock and see its LTP with a delayed-data badge
- [x] I can add virtual funds
- [x] I can place a buy order and the charge preview matches my hand calculation (`preview.test.ts`, `trade-window.test.tsx`: 50 × ₹1,257.50 → fill ₹1,258.15, charges ₹74.35, debit ₹62,981.85)
- [x] I am required to write a thesis before the order goes through (button disabled; schema rejects < 10 chars; `order-input.test.ts`)
- [x] The position appears in holdings or positions (`/holdings`, `/positions`, dashboard cards; `positions.test.ts`)
- [x] I can close it and the net P&L is correct to the paisa, DP included (Sell/Close on the row; `orders.test.ts` asserts closing cash − opening cash = net P&L; DP ₹15.34 once per scrip per day)
- [x] The trade appears in history with a full charge breakdown (`/orders`, expandable per row; `positions.test.ts` history case)
- [x] I can export a CSV that opens cleanly in Google Sheets (`/export`; BOM + CRLF + RFC 4180, tested to the byte — **open one in Sheets once to confirm**)
- [x] `npm run verify` passes
- [x] A `pg_dump` backup has run at least once (`npm run db:snapshot -- production`, 16 Sep 2026 — the script now takes a Neon branch name and fetches the URL through `neonctl`, so the production string never touches a command line)

**12 of 12.** Weeks 1–4 done by sprint day 3. Everything the sprint defines as done is done; what remains is use — the first real paper trade in a live session.

---

## 4. Open questions only you can close

1. ~~**Neon restore window**~~ — ✅ closed 2026-09-16. Set to 1h per
   `docs/deployment.md` §1.6 (minimize; nightly `pg_dump` is the real backup,
   history just costs storage on the 0.5 GB Free cap).
2. ~~**How delayed is Yahoo, really?**~~ — ✅ closed 2026-09-18. Measured on
   production 17 Sep: the quote written at 12:57:06 IST carried a source time
   of 12:57:02, and a trade's `quote_time` equalled the wall clock — NSE data
   on Yahoo's chart endpoint is near-live, not 15 minutes behind. The badge is
   now age-gated: DELAYED appears only when the feed is more than 2 minutes
   behind (`DELAYED_AFTER_SEC`), else the source time and age speak for
   themselves. Still worth one Kite side-by-side glance for your own
   confidence; BSE was not measured.
3. **Sync production's instruments** once: `gh workflow run sync-instruments.yml`
   (it runs Sundays otherwise). The holiday table was synced 15 Sep.
4. **GitHub cron is ~5 hours late on this repo** (deployment.md §3, measured
   14–17 Sep). The app's on-load check covers you whenever you look; if you
   want the 15:40 square-off and stop checks to run on time when you are
   *not* looking, set up an external `workflow_dispatch` trigger (cron-job.org
   → GitHub API with a fine-grained token). Your call — it needs a token you
   create.

Resolved on 15 Sep (moved to `docs/DECISIONS.md` change log): the two
rounding questions — settled by Zerodha's calculator source, not by rounding
policy: STT and stamp duty go to the rupee and NSE adds IPFT; the break-even
definition — a price covering both legs, as §4.3 rule 5 says (Zerodha's
"breakeven" is a per-share cost, not a price); the holiday list — 6 of 17
entries were wrong, now verified and self-correcting.

If you still want to see it with your own eyes: open `/dev` → **Test now** on
"Charge engine vs Zerodha calculator" and type any preset into
zerodha.com/brokerage-calculator. Every total will match (add ₹15.34 on a
delivery sell — their page omits DP).

Reference materials received and checked (`reference/*.md`): Zerodha's
charges page — every equity rate matches the defaults; the calculator's
sample contract note — every line reproduced, ₹1.15 of aggregation-level
difference on ₹1,134 explained, and its stamp-duty line is the one that is
wrong (statute rounds to the rupee). Realism decisions 1–4 adopted; see
`reference/answers.md` and the DECISIONS change log. Still wanted: one real
contract note with several small trades (`docs/reference-materials.md` §1).

---

## 4b. What next — for you, in order

The code is done; these are the hands-on steps only you can take.

1. ~~**Ship it**~~ ✅ **Shipped Sun 20 Sep as `dc76a9e`**: snapshot
   (`.snapshots/tradevector-production-20260920T160327Z.sql.gz`, 212 KB) →
   `0003_automation` migrated on production (4 journal rows, six new columns
   verified) → CI green → Vercel Ready → `/api/health` ok → both jobs
   dispatched on the new code (Sunday: `market not accepting orders —
   skipped`, `not a trading day — skipped`). Production's queued orders #1
   and #2 had already filled on the 17th; **#3 was queued for the 18th's
   open, which passed — Monday's 09:35 fill job will expire it; re-queue it
   if you still want it.**
2. **First real trade** in a session, then the row 17 backup again.
3. **Settings → Live prices**: pick the cadence you want on each device
   (15 s default; 5 s costs about 100k Vercel invocations a month if a tab
   stays open all session — fine for one trader).
4. **Open question 4** — decide whether the 15:40 square-off and the stop
   checks must run when you are *not* looking: an external
   `workflow_dispatch` trigger needs a fine-grained token you create.
5. **Once**: `gh workflow run sync-instruments.yml` (open question 3), and
   one Kite side-by-side glance at an LTP for your own confidence (question 2).
6. **Month 2, still open** (`docs/DECISIONS.md`): bracket orders (a plan is
   already enforced — a bracket is only the UI), MIS leverage (decision 23),
   T+1 settlement (24), the contract note with several small trades
   (`docs/reference-materials.md` §1).

## 5. Test inventory

| Suite | Count | Runs | Time |
|---|---|---|---|
| Unit (`npm run test:unit`) | 381 | offline, every `verify`, CI | ~8 s |
| Integration (`npm run test:integration`) | 116 | against the Neon `test` branch, `verify:full` | ~8 min (network; a full reseed is ~40 s there) |
| End to end (`npm run test:e2e`) | 28 | headless Chromium against `next dev` + the `test` branch; before a release. Every spec fails on any browser page error or `console.error`. `automation.spec.ts` resets the world before each test, so it is the slow one (~3 min, more when the test branch is cold) | ~8 min |
| **Total** | **525** | | |

| Area | Unit | Integration |
|---|---|---|
| `lib/money.ts` | 34 | — |
| `lib/time/`, `lib/market/market-clock.ts`, holiday list | 29 | 2 (`syncHolidays`) |
| `lib/charges/` (48 incl. all 12 Appendix A cases, each equal to Zerodha's calculator) | 48 | 9 |
| ESLint money rule (`lint-money.test.ts`) | 8 | — |
| `lib/env.ts` guards | 6 | — |
| `lib/dev/` (state, guards, scenarios) | 28 | 4 |
| Auth validation + argon2 | 18 | 4 |
| Funds (`deposit`, `withdraw`, concurrent movements on the per-user lock) | — | 8 |
| Instruments, quotes, watchlist, holidays | 34 | 7 |
| Trading: fill, order input, preview, mark, trade window render | 42 | — |
| Trading: `placeMarketOrder`, `placeOrderAction`, seeded positions view | — | 17 |
| History filters, CSV writer + datasets, profile form, headline numbers, service worker | 32 | 3 (history, export route, profile action) |
| Trading edge cases (`orders-edge.test.ts`): racing orders on the cash lock, session boundaries to the second, holiday, 30-min quote boundary, zero price, delisted/BSE-X refusals, BSE charges, 1-paisa tick, DP across NSE/BSE twins and across days, add-after-partial-exit allocation, negative R | — | 11 |
| Queued orders (`market-clock` nextOpen; `queued-orders.test.ts`) | 6 | 15 |
| Bid/ask: modelled book, the explainer's order book, the setup guide | 17 | — |
| Chart: timeframes, Yahoo candles, synthetic bars, markers, payload, cache (`candles.test.ts`, `candle-cache.test.ts`); payload + route (`chart.test.ts`) | 17 | 2 |
| Automation: triggers (stop / target / limit / square-off reference), corporate-action maths + Yahoo events, the manual form, the bar window + cache bypass | 12 + 4 + 5 + 4 | 10 (`automation.test.ts`) + 6 (`automation-scenarios.test.ts`: every automation scenario applied and run on the fixture bars) |
| Analytics (`analytics.test.ts`): every Charter §15 metric on a hand-built book; the cache round trip | 9 | 1 |
| Live prices (`refresh-pref.test.ts`): the setting's parser and floor, the DELAYED threshold | 2 | — |
| Provider fixture | 5 | — |

---

## 6. How to update this file

- Flip a row's status **in the same commit** as the work.
- Add a "Verified by" that names the test file or the command — not "works".
- If a task was done on a different day than planned, say so in Notes; the
  plan's dates are the reference, the notes are the truth.
- New open questions go in §4; resolved ones move to `docs/DECISIONS.md`'s
  change log with the date.
