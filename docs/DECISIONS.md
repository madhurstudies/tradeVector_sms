# TradeVector — Decisions Log

Every open question from Charter §20, pre-filled with the recommended answer.
**Spend 15 minutes: change what you disagree with, delete this line, commit.**

Once committed, these are settled. Claude Code reads this file instead of
re-litigating architecture mid-sprint. If you change one later, add a dated
entry at the bottom rather than editing history.

---

## Locked for v0.1

| # | Decision | Answer | Rationale |
|---|---|---|---|
| 1 | Framework | **Next.js 15+ (App Router), TypeScript strict** | One repo, Server Actions remove the API layer, best PWA support, free deploy |
| 2 | Styling | **Tailwind CSS + shadcn/ui** | Kite's UI is dense and utilitarian; you own the component code |
| 3 | Database | **PostgreSQL on Neon (free tier)** | Relational ledger needs transactions and integrity. Scale-to-zero fits a single-user app. Branching makes agentic schema work safe. |
| 4 | ORM | **Drizzle** | Lighter than Prisma, SQL-native, better serverless cold starts |
| 5 | Auth | **Auth.js v5, credentials provider, argon2id** | Free, self-contained, no third-party dependency |
| 6 | Validation | **Zod** | Shared schemas client and server |
| 7 | Testing | **Vitest** (unit + integration). No Playwright in month 1. | E2E is slow and brittle; defer |
| 8 | Server state | **TanStack Query** | Polling and caching is exactly the LTP problem |
| 9 | Client state | **Zustand** | Trade window + watchlist UI state, no boilerplate |
| 10 | Hosting | **Vercel Hobby** | Free forever, non-commercial clause is fine for personal use |
| 11 | Domain | **Vercel subdomain** for v0.1 | Custom domain is ₹700/yr of vanity; add later |
| 12 | Market data | **Yahoo Finance** via `YahooProvider` | Only free source with full NSE+BSE coverage. ~15 min delayed. |
| 13 | Data abstraction | **`QuoteProvider` interface from commit one** | Yahoo is unofficial with no SLA; make the swap a one-file change |
| 14 | Money type | **`BIGINT` paise, `Paise` branded type** | Float arithmetic on layered percentage charges produces visible errors |
| 15 | Charts | **None in v0.1** | TradingView exists and is free |
| 16 | Journal at entry | **Required — blocks order submission** | Cannot be backfilled. The behavioural analytics depend entirely on it. |
| 17 | Multi-user | **Schema is user-scoped; no multi-user UI** | `user_id` on every table is 90% of the work and costs nothing now |
| 18 | Repo visibility | **Private until Phase 4** | Public repos have their own Actions-cron expiry rules; also you'll want to polish before it's a portfolio piece |
| 19 | Cron / scheduled work | **GitHub Actions runs the job script directly against Neon** | Vercel Hobby's 10s function timeout can't hold candle reconstruction |
| 20 | Analytics computation | **Precomputed nightly into a cache table** | Same timeout reason; also much faster to render |

---

## Deferred to month 2+

| # | Decision | Provisional answer | Revisit when |
|---|---|---|---|
| 21 | Intraday fill realism | Hybrid: delayed LTP for display, **candle reconstruction** for fills and SL/TP | Building automated SL |
| 22 | Slippage model | Fixed **5 bps**, configurable | After 30 real trades — compare to your gut |
| 23 | MIS leverage | Single global multiplier, **default 5x** | If position sizing practice feels unrealistic |
| 24 | T+1 settlement | **Ignore** in v0.1 | If you start caring about capital recycling |
| 25 | Corporate actions | Manual entry + overnight-gap detection heuristic | Before your first split |
| 26 | Auto square-off | Manual close in v0.1 | When you stop watching the market at 15:20 |
| 27 | Export format | **CSV** (lighter, imports straight to Sheets) | Only if you want multi-sheet pivots |
| 28 | Circuit limits / liquidity checks | Not modelled | Phase 3 |
| 29 | Options / futures | **Out of scope entirely** | Different charge math, different margin math. Separate project. |

---

## Explicitly rejected

| Option | Why not |
|---|---|
| MongoDB / document store | Financial ledger needs transactions and referential integrity |
| Supabase | Don't need its auth/storage/realtime; Neon's branching is more useful here |
| Separate Express/FastAPI backend | Two deploys, two repos, CORS, more surface for a solo dev |
| Spring Boot | Heaviest option, scarce free JVM hosting. Do a *different* project in Spring for coursework. |
| Render | Free Postgres expires after 30 days — disqualifying for a permanent trade record |
| Cloudflare Pages/Workers | 10ms CPU ceiling and Next.js adapter gaps. Reconsider only if monetising (its free tier allows commercial use, Vercel's doesn't). |
| Direct NSE scraping | Against their ToS, endpoints break by design, bot detection |
| localStorage for any trade data | Data loss risk on the thing that is the entire point of the project |

---

## Change log

Append here. Never edit rows above.

| Date | Decision # | Change | Reason |
|---|---|---|---|
| 2026-09-14 | — | Initial log committed | Sprint start |
| 2026-09-15 | Charter §4.3 rule 3 | STT and stamp duty round to the nearest **rupee**, not paisa; NSE exchange line is transaction charge + IPFT (₹10/crore), each rounded separately | Zerodha's calculator source (`brokerage.js`) does exactly this; with it the engine returns the charter's ₹82.72 round trip to the paisa. Charter's ≈ ₹30.25 example predates IPFT — live figure is ₹30.34. |
| 2026-09-15 | Charter §4.3 rule 5 | Break-even is a **price** covering entry + exit charges (DP included), rounded to the tick in the safe direction | Zerodha's "breakeven" is charges ÷ qty, a per-share cost; the §13 mockup's ₹1,258.86 covered entry only. The engine's number is the one that answers "what exit price loses me nothing". |
| 2026-09-15 | Charter §7 | `lib/market/holidays-2026.ts` is the source of truth for `market_holidays`; `syncHolidays()` replaces the year on every seed and weekly housekeeping run | The hand-typed list had 4 wrong dates, 2 missing, 3 weekend entries. `onConflictDoNothing` would have kept the wrong rows forever. |
| 2026-09-15 | — | ESLint bans raw arithmetic on `*Paise` identifiers and the `as Paise` cast outside `lib/money.ts` | Sprint Week 1 Tuesday item. The type brand stops assignment, not computation. |
| 2026-09-15 | Charter §5.3 | Tick size is per instrument: ₹0.01 below ₹250, ₹0.05 above, set from the last close by the instrument-sync job | NSE circular, effective 10 June 2024, reviewed monthly. `TICK_PAISE = 5` becomes the fallback only. |
| 2026-09-15 | Charter §5.5 | MIS is refused on trade-for-trade scrips (NSE BE/BZ, BSE T/XT/Z) with the broker's message; the instrument row carries series/group | Kite refuses it; a simulator that allows it trains a habit the market punishes. |
| 2026-09-15 | Charter §5.3 | Slipped fills round to the tick in the safe direction — buys up, sells down — not to nearest | Nearest is optimistic half the time; same rule `breakEvenPrice()` already uses. |
| 2026-09-15 | Charter §4.1 | BSE trading limited to the ₹375/crore groups (A, B, …) in v0.1; X/XT/Z/ZP (₹10,000/crore) and SS/ST (₹1,00,000/crore) not tradeable | zerodha.com/charges lists the group rates; `reference/zerodha-charges-page.md`. One BSE rate in the profile stays honest only inside that set. |
| 2026-09-15 | Charter §4.3 rule 3 | Stamp duty rounds to the rupee — confirmed by statute, not just by Zerodha's calculator | Indian Stamp (Collection through Stock Exchanges…) Rules 2019: "rounded off to the nearest rupee". Zerodha's sample contract note keeps paise and is wrong; `reference/sample-contract-note.md`. |
| 2026-09-16 | Charter §5.1, §5.4 | ~~v0.1 accepts market orders 09:15–15:30 IST only; outside that the window refuses~~ **Superseded the same day** — see the queued-orders row below. | |
| 2026-09-16 | Charter §5.5, decision 23 | A **SELL closes an open position of the same product**; sell-first (short) MIS waits for leverage. **MIS is 1×** in v0.1 — a buy needs turnover + charges in cash, like CNC | Short-selling and leverage are the same margin rule; building one without the other would invent a margin model the charter says to defer. |
| 2026-09-16 | Charter §5.1 | Refusals the **account** causes — short of cash, nothing to sell — are stored as `REJECTED` orders with the reason and the journal; refusals that never amounted to an order (bad qty, closed market, stale quote, MIS on T2T, plan the wrong way round) write nothing | "I tried to buy more than I could afford, feeling FOMO" is behavioural data the analytics want; a typo is not. |
| 2026-09-16 | Charter §5.2 | Realised P&L is **allocated from the position's own trades** (cost × shares sold ÷ shares bought), not from the rounded average entry; a full close therefore reconciles with the ledger to the paisa | The rounded average loses up to a paisa per share; over 75 shares that was 25 paise of P&L the ledger never saw. `orders.test.ts` asserts closing cash − opening cash = net P&L. |
| 2026-09-16 | Charter §9 | Every fill writes **two ledger rows**: `TRADE_DEBIT`/`TRADE_CREDIT` for the shares and `CHARGE` for the charges, each with its running balance and `reference_id` = trade | The Funds page can show what the market took and what the broker took as separate lines, which is the point of the project. |
| 2026-09-16 | Charter §5.3 | A fill is refused if the quote is **older than 30 minutes** during the session | A cached row surviving a failed Yahoo refresh is not a price to trade on. |
| 2026-09-16 | Charter §13 | Positions and Holdings show **two P&L columns**: the broker's gross and "Net if closed now" — the lot sold at the LTP through the order's own fill and charge model, minus charges already paid | The gap between the two is the project's whole thesis made visible on every row, every refresh. |
| 2026-09-16 | Charter §9, decision 16 | The **exit-side journal** is captured on the SELL window (exit reason required; feeling, mistakes, lesson optional) and, on a full close, copied onto the entry order's journal as `emotion_post` / `mistakes` / `lesson` | The entry row then reads as one complete story for the behavioural analytics; a partial exit leaves the after-half empty until the position is gone. |
| 2026-09-16 | Decision 26 | No auto square-off in v0.1; an MIS position left past its day is shown in red as **"not squared off"** and closes at today's price | Manual close is the sprint's call; hiding the consequence would make the simulator kinder than the broker. |
| 2026-09-16 | Appendix D §D.6 | Seed users `holdings@local` and `intraday@local` get their positions **through `placeMarketOrder`** at a fixed mid-session instant, flagged `is_seed_data` on every row; users are seeded concurrently | Hand-typed position rows drift from what the code writes; the real path cannot. Concurrency took a reseed from 74 s to 14 s. |
| 2026-09-16 | Charter §9, §10 | Every cash movement takes a **per-user advisory transaction lock** (`pg_advisory_xact_lock(hashtext(user_id))`) before reading the running balance — `lockUserCash()` in `lib/db/queries/funds.ts`, used by deposit, withdraw and order placement | `SELECT … FOR UPDATE` on the latest ledger row does not serialise inserts: the waiter wakes to the same, unchanged row and computes from a stale balance. Two racing orders both filled from cash that covered one; the ledger's running balances disagreed with their amounts. Found by `orders-edge.test.ts`. |
| 2026-09-16 | Charter §4.3 | Editing the charge profile **creates a new version** (`createProfileVersion`) and deactivates the old row; rows are never edited | Every trade snapshots `profile_version`; a history whose rates can be rewritten is a history whose P&L can be rewritten. Reset-to-defaults is a version too. |
| 2026-09-16 | Charter §16 | CSV, four files, UTF-8 BOM + CRLF + RFC 4180; money as `1258.15`; IST timestamps spelled out in `*_ist` columns; leading `= + - @` neutralised | Sheets and Excel open it with no wizard; a bare ISO-Z instant would be shifted to the viewer's zone; a thesis starting with "=" must not become a formula. |
| 2026-09-16 | Charter §14 | Service worker caches hashed static assets and an `/offline` page only; `/api`, `/dev`, non-GET and every data page are never cached | A stale price served from cache is the one thing this app must never show. |
| 2026-09-16 | Charter §13 | The trade window is **hosted by the app layout** (`TradeWindowHost`), not by the button that opened it; Risk : Reward is measured from the **fill**, not the LTP | A full Sell re-renders the Holdings row away and took the confirmation with it. The fill is the price you actually enter at; the mockup's 1 : 1.91 was from the LTP. |
| 2026-09-16 | — | Playwright E2E exists (5 tests) but is **not in CI**: it needs the `test` branch secret and a Chromium download | CI stays secret-free and fast; the suite runs locally before a release, and its two catches so far were UI-only. |
| 2026-09-16 | Charter §5.1 | **Orders outside market hours are queued** (`queued_orders`, a request table — not one of the append-only three) and filled by a job at the next session's **opening price** (`Quote.dayOpenPaise`, once the delayed feed shows a quote from today's session after 09:15), through `placeMarketOrder` with `queued` set: `placed_at` = when queued, `executed_at` = when the job ran, `quote_time` = 09:15, `fill_method` = `amo_open`, the queue row resolved in the fill's transaction. Cash for queued buys and shares for queued sells are counted as committed; a request is good for one session and expires unfilled; a gap that makes it unaffordable becomes a REJECTED order at the open | This is what a broker's after-market market order does. Yesterday's LTP would be a fiction; refusing outright made the tool unusable in the evening, when a retail trader actually thinks. Keeping the request out of `orders` keeps the append-only rule intact: an `orders` row is still born resolved. |
| 2026-09-16 | Charter §5.3 | The trade window shows a **modelled bid / ask**: bid = the sell fill, ask = the buy fill, from the slippage setting and the tick, labelled "modelled" with a `?` to `/help/bid-ask` | The delayed feed has no order book (the chart endpoint carries none; the quote endpoint needs a crumb). A model that says it is one teaches the spread honestly; fake depth would not. |
| 2026-09-16 | Charter §13, §3 | **Charts: TradingView Lightweight Charts™** (Apache-2.0, ~45 KB, bundled) fed by Yahoo's chart endpoint per timeframe (1m/1d … 1mo/max); bars are **never stored** — a 30 s / 5 min in-memory cache per instance only; your fills come from `trades` and are snapped to the bar containing them, so the dot is on every timeframe; the library's attribution logo stays on. Rejected: TradingView's Advanced Charts (licence application, iframe), embed widgets (their data, no custom markers), Highcharts (commercial), ApexCharts/Chart.js (no financial time axis) | Zero rows in Neon, one Yahoo call per timeframe view, a library built for exactly this. Seconds bars are not offered: the feed has no tick data, and pretending otherwise would be the "live" lie the charter forbids. |
