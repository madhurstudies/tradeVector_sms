# Session guide — handover from 17–18 Sep 2026

Written at the end of the session that built the "yellow" block (automation),
the analytics page and live prices. Everything below is either **done and
sitting uncommitted in the working tree**, or **still to do**, broken into
sprints that each fit one 5-hour Claude Code usage window. Nothing here is
committed yet — production is still on `e340af4`.

Read §1 to know what exists, §2 for what is left of *this* work (finish it
first — it is the only way the last two days become a commit), §3 for the
sprints after that. §4 records the answers given during the session so they
are not lost with the chat.

> **Update, 19–20 Sep (Sprint 0 in progress — §0 below).** §2.1–2.4 are done;
> §2.5–2.6 follow in the same session. Everything in §1 still holds unless §0
> says otherwise.

---

## 0. What the 19–20 Sep session did (Sprint 0, §2)

### 0.1 The review, and what it found

The `review-automation-live-prices` run (`wf_7fea0b2d-ca4`) could not be
resumed across sessions; its journal had the money finder (11 findings) and
the UI finder (4) complete, 7 money findings confirmed by refuters, and the
time finder dead. A second run on the fixed tree (`review-sprint0-fixes`,
time / money / concurrency finders, 3 refuters each) delivered 24 findings
before the session limit killed all 72 refuters; each was traced by hand and
12 held. A third pass — six skeptics, one per fix cluster, told to break the
fix — challenged five and was right each time. Total: **25 defects fixed**,
all in money or time, none introduced by the fixes themselves except the
five the skeptics caught and one the E2E suite caught. `docs/DECISIONS.md` has four rows dated
2026-09-19 with the rules; the short list:

| # | Defect (file) | Rule now |
|---|---|---|
| 1 | Corporate action rescaled / credited positions opened after the ex-date (`corporate-actions.ts`) | Only shares held before the ex-date: a post-ex-date BUY leg is never doubled (10 pre + 10 post → 30; sold-and-rebought on the day → only the pre-ex shares); a dividend pays whoever held on the ex-date, a position closed that day included |
| 2 | Two runs credited a dividend twice; one bad row (a 1:10 consolidation on 5 shares) aborted every run | Claim-first `UPDATE … WHERE applied_at IS NULL` inside the tx; cash lock + re-read per position; per-action try/catch → logged, skipped |
| 3 | Cost basis after a split mixed pre-/post-split units (`place-order.ts`) | `allocatedCost = boughtTurnover − avg × remaining`; `positionLegs` no longer reads `corporate_actions` |
| 4 | Queued fill's stop walk started at the job's clock; then skipped the opening bar | Cursor = `quoteTime − 1 ms` for a queued fill: the whole 09:15 bar is after the fill |
| 5 | MIS stop touched at 15:25 exited as `SL_HIT` without the penalty (`automation.ts`) | An MIS plan is judged only on its own day's bars before 15:20; MIS cannot be opened from 15:20 (queued fills exempt — they fill at the open); a resting MIS limit stops looking at 15:20 |
| 6 | Plan edit rewrote `risk_per_share` (36R on a 1.5R trade) and, once fixed to move the cursor, skipped bars the old plan owed (`plan.ts`, `trade/actions.ts`) | `updatePlanAction` runs the check first (a touched stop is executed and the edit refused "not open"), then the cursor moves to the edit; entry risk never rewritten |
| 7 | Add-on BUY bringing a plan (or half of one) was judged on bars from before it | A position with any plan keeps it whole; a plan-less one takes the add-on's plan dated from the add-on |
| 8 | In-progress bar consumed by the cursor; a limit decided on the bar before it existed (lagging feed); a mid-bar limit filled at a pre-order open | Cursor advances only past complete bars; `barsFrom` needs `start ≤ at < start + step`; the placing bar fills at the limit |
| 9 | Overnight position judged on 5m bars all day | `barsSince()`: earlier days on the coarse timeframe, today on 1m (keeping today's coarse bars that ended before the first minute bar) |
| 10 | In-session check judged stops against post-split bars — only the job fetched events (`automation-deps.ts`) | `appGetEvents` memoised per scrip per IST day, passed by every caller (check, job, dev, queued fill); a failed Yahoo call throws (was `[]`) so the memo retries |
| 11 | Queued SELL on the ex-date filled pre-split shares at the post-split open (`queue-order.ts`) | `fillQueuedOrders` runs `syncCorporateActions` first |
| 12 | Job + page check racing on one stop: the loser wrote a REJECTED "Nothing to sell" order + journal row | An automated exit finding no position writes nothing (a trader's own queued limit short of shares is still recorded) |
| 13 | Cursor write clobbered a plan edit in flight | Step 3 re-reads the position before judging; cursor written compare-and-set |
| 14 | Step 2 (resting SELL LIMIT close) and `fillQueuedOrders` (queued SELL close) never refreshed analytics; a throw in step 3/4 skipped the refresh loop | Both refresh; the loop is in `finally` |
| 15 | Client and server check throttles both 45 s → half the checks dropped (`refresh.ts`, `auto-refresh.tsx`) | `SERVER_CHECK_EVERY_MS` = 40 s, one module; AutoRefresh has a busy flag around the whole tick; `<CheckOnLoad>` re-runs on soft navigation |
| 16 | The E2E split scenario, once clocked on the day after the buy, sold 50 of 100 shares: a 6 s check read the position pre-split, saw the split *recorded* (so not "suspicious"), judged ₹1,230 against ₹640 bars, and its SELL landed after the rescale | Charter §6 guard in step 3: a scrip that opened ≥ 25 % from its previous close with no action **applied** this week has its plan held (`waiting`, "split?") until one is recorded — the only defence when Yahoo lists the split late; and an automated exit whose position quantity changed since it was judged writes nothing (`Position changed since it was judged`) |

Deferred (LOW, recorded in `docs/progress.md`): analytics `hadPlan` reads the
current plan; a marketable limit's `reference_ltp`/`slippage_cost` record the
capped fill; a plan price set on the ex-date morning before the split is on
file is scaled like a pre-split one; R after a split with a pre-split partial
sell mixes units; an MIS overdue > 4 days is judged on 15m bars straddling
15:20; `refreshAnalytics` is last-writer-wins; a tab opened before 09:15 with
Live prices *Off* never runs the check; an open trade window synced from a
Positions row's partial `held` after a cross-page navigation.

### 0.2 Other changes

- `corporate-action-split` scenario / E2E now clocked **Wed 16 Sep** with
  ex-date 16 (a buy on the ex-date is not entitled under rule 1).
- `automation-stop-hit` scenario / E2E: the walk is now 5m for Tuesday and
  1m for Wednesday from 09:46 (where the fixture's 150 minute bars begin), so
  the exit is the **09:46 bar** (open ₹1,223.75 gapped through the stop → fill
  ₹1,223.10, net −₹1,905.48), not the 09:55 5m bar.
- `quotes.test.ts` aligned with the 5 s session TTL (it assumed 60 s).
- `.claude/settings.json` (graphify hook, absolute path) is gitignored;
  `.claude/workflows/` is committed.
- `tests/integration/zz-review-probe.test.ts` (a refuter's probe) deleted —
  its four probes became real cases in `automation.test.ts`.
- Test inventory: 381 unit · 116 integration · 28 E2E = 525.

### 0.3 §2 status

| Step | Status |
|---|---|
| 2.1 review → fixes → `npm run verify` | ✅ (three passes, see 0.1) |
| 2.2 integration suite green | ✅ 115/115 (run after every round) |
| 2.3 `graphify update` + one clean E2E run | ✅ graph current · E2E 28/28 (the split scenario failed twice first — that was defect 16, fixed) |
| 2.4 `next build` + commit | ✅ build clean · `dc76a9e` (94 files, +8,663 / −249) |
| 2.5 snapshot → migrate → push → deploy → fill the two real orders | ✅ snapshot `tradevector-production-20260920T160327Z.sql.gz` (212 KB) · `0003_automation` migrated (columns verified) · CI green · Vercel Ready · `/api/health` ok · both jobs dispatched and skipped correctly for a Sunday. Orders #1–2 had filled on the 17th already; **#3 (queued for the 18th's open) will be expired by Monday's 09:35 job — re-queue by hand if wanted** |
| 2.6 progress.md / DECISIONS | ✅ in the same commit; §4b item 1 closed in the docs commit after it |

**Next: §3 Sprint 1** — the production watch on Monday's session (Live prices
at 5 s and 15 s, the DELAYED badge, the Vercel invocation count), the first
real trade + snapshot, and open questions 3 and 4. Nothing in Sprint 1
needs code except the optional Playwright-in-CI item.

---

## 1. Where things stand

Baseline commit: `e340af4` (queued orders, bid/ask, chart, setup guide).
Working tree: 52 tracked files changed (+1,074 / −240) and 35 new paths.
`git status --short` lists them; the important ones are named below.

### 1.1 Built this session (all verified locally, none committed)

| Block | What it does | Key files | Proof |
|---|---|---|---|
| Limit orders | Rest in `queued_orders` (`order_type LIMIT`), fill on the first bar that reaches the limit at the limit with no slippage; marketable limits fill at once at the better price; tick-aligned only | `lib/trading/queue-order.ts`, `lib/trading/triggers.ts`, `lib/trading/order-input.ts` (`checkLimit`), trade window Type MKT/LMT | `order-input.test.ts`, `triggers.test.ts`, `automation.test.ts`, E2E `automation.spec.ts` #1–2 |
| Stops / targets enforced | Candle reconstruction: stop on the bar low → market fill at min(stop, open) + slippage; target on the high → exact; both in a bar → stop unless it opened at the target; entry bar skipped; cursor `positions.stops_checked_at` | `lib/trading/triggers.ts`, `lib/trading/automation.ts` §3, `execution` on `placeMarketOrder` | 12 unit + 4 integration + scenario tests; E2E #3, #5 |
| Auto square-off | After 15:30, open MIS closes at the 15:20 bar's open with ₹50 + GST inside `total_paise` (`charge_breakdowns.squareoff_penalty_paise`), ledger CHARGE row names it; overdue days close at *their* 15:20 | `automation.ts` §4, `squareOffReference` | integration + scenario; E2E #6 |
| Corporate actions | Yahoo `events` ingest (splits, dividends; bonus arrives as a split) + manual page `/settings/corporate-actions`; applied once on the ex-date to every open position; dividend = ledger row; ≥ 25 % overnight gap → "gap — split?" badge | `lib/trading/corporate-actions.ts`, `corporate-action-input.ts`, `lib/market/yahoo.ts` (`parseYahooEvents`), `components/settings/corporate-action-form.tsx` | 4 + 5 unit, integration, scenario; E2E #8 |
| Plan edits | `updatePlan()` → `order_modifications` rows per changed field, `sl_widened` on lowering/removing a long's stop; "edit plan" on every position row | `lib/trading/plan.ts`, `components/positions/plan-editor.tsx` | integration; E2E #7 |
| In-session check | `<CheckOnLoad>` in the layout runs the queued fill + automation for the trader on every page opened in the session (server throttle 45 s/user); `automation.yml` cron is the backstop | `components/check-on-load.tsx`, `app/(app)/trade/actions.ts` `checkNow`, `.github/workflows/automation.yml`, `scripts/jobs/automation.ts` | E2E `queued-orders.spec.ts` #3 |
| Analytics (Charter §15) | Expectancy, edge, cost, behaviour, buckets, curve — pure `computeAnalytics` over closed positions, cached in `analytics_cache`, refreshed after each close and by Recompute | `lib/analytics/{compute,load,cache}.ts`, `app/(app)/analytics/`, nav tab | 9 unit + 1 integration; E2E #4 |
| Live prices | Settings → Live prices (5/10/15*/30/60/300 s/off, per browser); `<AutoRefresh>` on dashboard/watchlist/holdings/positions/orders/chart re-renders server components each tick, runs the check every 45 s; an open trade window follows its launcher's fresh props (`useSyncTradeWindow`); chart re-fetches; `CACHE_TTL_OPEN_MS` and `CANDLE_TTL_LIVE_MS` = 5 s; DELAYED badge only when the feed is > 120 s behind | `components/auto-refresh.tsx`, `lib/market/refresh.ts`, `components/settings/refresh-select.tsx`, `trade-window-host.tsx`, `lib/market/provider.ts` (`isDelayed`) | `refresh-pref.test.ts`; E2E `live-prices.spec.ts` 3/3 |
| Migration | `drizzle/0003_automation.sql` — 6 columns + 1 unique index. Applied to **dev** and **test** branches with `push --force`. **Not on production.** | `drizzle/0003_automation.sql`, `meta/0003_snapshot.json`, `_journal.json` | — |
| Docs | DECISIONS rows (2026-09-17/18), progress rows 20–27 + §4b "What next", open question 2 closed, test inventory 501, deployment §3/§4.4, dev-tools, CLAUDE.md gotchas (bars decide, corporate actions, Yahoo near-live) | `docs/*`, `CLAUDE.md` | — |
| Knowledge graph | `graphify-out/` (gitignored) + `.claude/settings.json` hook that asks for `graphify query` before grepping | — | — |

### 1.2 Bugs found and fixed this session (worth knowing why)

1. **Queued orders on production never filled** — three causes, none a
   finance concept: (a) GitHub cron on this repo fires hours late or not at
   all (measured 14–17 Sep; only manual `workflow_dispatch` runs exist), (b)
   production is on `e340af4`, which has no `<CheckOnLoad>`, (c) nobody
   pressed "Fill now". Yahoo data and `day_open_paise` were fine.
2. **`<CheckOnLoad>` refreshed nothing in dev** — React dev mode runs the
   effect twice; the second call was throttled server-side and the first was
   cancelled on cleanup, so the fill happened but the page never refreshed.
   Cancellation removed (`components/check-on-load.tsx`).
3. **`checkNow` throttle vs a pinned clock** — a clock moved backwards was
   "too soon"; now `since >= 0 && since < 45 s` (`trade/actions.ts`).
4. **`restingRelianceLimit` seed** returned early if *any* queued RELIANCE
   order existed; now keyed on its own `queued_at`.
5. **Corporate-action form blanked the scrip after a refused submit** —
   React 19 resets the form after the action; `<select>` resets to the
   option selected at mount. Fixed with `key={values.instrumentId}`.
6. **`refreshMs(null)` read as "off"** (`Number(null) === 0`) — caught by the
   unit test written first.
7. **E2E `automation.spec.ts`** (never run before): Type toggle is
   `role="radio"`, case-insensitive `hasText`, the panel's own "Journal"
   heading, Next's route announcer is `role="alert"`, and cross-test state
   (positions merging) — now resets the world in `beforeEach`.
8. Scenario `corporate-action-split` text said −₹31,463.75; the true gross is
   −₹31,470.00 (50 × (628.75 − 1,258.15)).

### 1.3 Verification status at handover

| Check | Status |
|---|---|
| `npm run verify` (typecheck + lint + 378 unit) | ✅ green, last run after the final edits |
| `npm run audit` | ✅ all invariants hold |
| E2E `live-prices.spec.ts` (3) | ✅ |
| E2E `queued-orders.spec.ts` (4) | ✅ |
| E2E `automation.spec.ts` (8) | ✅ 7/8 in one run + #8 alone after the form fix; a full clean run has **not** happened since (Neon test branch was slow: ~1.4 min per test) |
| E2E `chart` (6), `help-pages` (2), `trading-loop` (5) | ✅ in the last full run |
| `npm run test:integration` (95) | ❌ **not green yet** — two runs died on the network (`EAI_AGAIN` DNS, `CONNECT_TIMEOUT`), a third was interrupted. Code changes since the last green run: `lib/dev/scenario-seeds.ts` guard, `trade/actions.ts` throttle line, the TTL constants |
| Review workflow `review-automation-live-prices` (`wf_7fea0b2d-ca4`) | ⏳ running at handover; two findings recorded so far (§2.1) |
| `next build` | not run this session |

---

## 2. Sprint 0 — finish and ship this work (the rest of the current window, ~90 %)

Order matters: the review may change code, code changes need the suites, the
suites gate the commit, the commit gates the deploy. Budget guide in
parentheses is a share of one 5-hour window; the whole sprint should fit in
the ~4.5 h left.

### 2.1 Read the review workflow, apply what survived (≈ 20 %)

The workflow `review-automation-live-prices` (run `wf_7fea0b2d-ca4`) reviews
the uncommitted diff on three dimensions (money / time / UI) and has three
refuters vote on every finding. `/workflows` shows it; when it completes, the
result is `{confirmed, refuted}`. If the session ended before it finished,
resume it — completed agents return cached:

```
Workflow({ scriptPath: "~/.claude/projects/-home-madhur-projects-and-paths-tradeVector-sms/ef47f39f-5ca0-4043-87ef-b1b0fdd5c744/workflows/scripts/review-automation-live-prices-wf_7fea0b2d-ca4.js",
           resumeFromRunId: "wf_7fea0b2d-ca4" })
```

Two findings were already confirmed in its journal before handover — apply
both even if the run never completes:

1. **HIGH — `applyDueActions` rescales positions opened after the ex-date**
   (`lib/trading/corporate-actions.ts` ~L134). The first job run for a scrip
   pulls three months of Yahoo events (`range=3mo`), inserts them unapplied,
   and `applyDueActions` then rescales/credits *every* OPEN position in the
   scrip — including one bought post-split at the post-split price (it
   becomes 2× shares at half the average and sells for double the cash;
   `positionLegs.adjusted` stays false because the ex-date precedes the
   leg). Dividends credit holders who were never entitled.
   **Fix:** filter the position query to `opened_at < IST start of ex_date`
   (same rule `positionLegs` uses); add an integration test that opens a
   position *after* the ex-date and asserts it is untouched, and one that
   opens 10 pre + 10 post and expects 30, not 40.
2. **MEDIUM — client and server check throttles are both 45 s**
   (`components/auto-refresh.tsx` L39, `trade/actions.ts` L107). At 15 s and
   5 s ticks the client calls the check at exactly 45.00x s; whichever
   request reaches the server faster makes `since < 45 s` and the check is
   silently dropped — effective cadence 90 s about half the time.
   **Fix:** server `CHECK_EVERY_MS` 40 s (or client 60 s); make the comment
   in `lib/market/refresh.ts` say the client window must exceed the server's.

Anything else the workflow confirms: fix if it is a real money/time defect,
note it in progress.md if it is deferred. Then `npm run verify`.

### 2.2 The integration suite, green (≈ 15 %, mostly waiting)

```
time psql "$(neonctl connection-string test --database-name tradevector_test)" -Atc "select 1"   # warm the branch first; expect ~1–10 s
npm run test:integration            # 95 tests, ~8 min; expect "Test Files N passed"
```

If it dies with `EAI_AGAIN` / `CONNECT_TIMEOUT`, it is the network or a cold
Neon compute, not the code: rerun once warm. The `verify:full` script runs
unit + integration together if you prefer one command.

### 2.3 Knowledge graph + one clean end-to-end run (≈ 15 %)

```
graphify update .                   # AST-only, keeps graphify-out/ current (CLAUDE.md rule)
npm run test:e2e                    # 28 tests; ~8 min warm, more when the test branch is cold
```

Expect 28 passed. `automation.spec.ts` resets the DB before every test — the
slow one. A stray `next dev` from an earlier run blocks Playwright's server
("Another next dev server is already running … PID"): `kill <PID>` and rerun.

### 2.4 Build and commit (≈ 10 %)

```
npx next build                      # first time this session; watch for RSC/client boundary errors
git add -A                          # reference/*.md only from reference/; graphify-out/ is ignored
git commit -m "feat(automation): limit orders, enforced stops/targets on bars, auto square-off, corporate actions, plan edits, analytics, live prices"
```

`.claude/settings.json` (graphify hook) is new and untracked — commit it or
add it to `.gitignore`; it only affects Claude Code sessions in this repo.
Never commit `.env.local` or anything under `reference/` that is not `*.md`.

### 2.5 Deploy (≈ 20 %, sequential, do not skip the snapshot)

```
npm run db:snapshot -- production                                        # .snapshots/…; verify the file exists and is > 100 KB
DATABASE_URL=$(neonctl connection-string production) npx drizzle-kit migrate   # applies 0003_automation only; never `push` on production
git push                                                                 # CI: verify + audit
```

Then: Vercel → deployment Ready → `curl -s https://tradevector-rosy.vercel.app/api/health`
→ log in, Settings shows "Live prices", the watchlist footer says "Refreshes
on the cadence set under Settings → Live prices". Then the two real orders
queued on 16 Sep (still `QUEUED` on production):

```
gh workflow run fill-queued-orders.yml && sleep 90 && gh run list --workflow=fill-queued-orders.yml --limit 1
gh workflow run automation.yml
psql "$(neonctl connection-string production)" -Atc "select id, status, resolution from queued_orders order by id"
```

Both rows should read `FILLED` at that session's open (or `EXPIRED` if the
day's open never came through — then re-queue by hand).

### 2.6 Leave the record straight (≈ 5 %)

progress.md row 27 and §4b are written; after the deploy tick the Buffer
"Tue 13" row (first backup after real trades) if a trade happened, and move
the review workflow's verdicts into DECISIONS if any changed a rule.

---

## 3. Sprints after this — one 5-hour window each

Sizing comes from this session: the whole yellow block + analytics took
~1.5 windows of heavy Claude use; live prices + E2E debugging ~0.6. A sprint
below is ~70 % building, ~20 % tests and suites, ~10 % docs + commit. Per
window: `/clear` first, plan mode for anything over two files, one
`npm run verify` loop, commit before the window ends, and stop 15 % early to
update `docs/progress.md` in the same commit. If a sprint runs long, the
"Fallback" line says what to cut so the window still ends with a commit.

### Sprint 1 — Production watch and the open questions (mostly you, light Claude)

Goal: see the new mechanism work on real data for one full session.

- Watch one live session on production with Live prices at 5 s on one tab
  and 15 s on another: do prices move, does the badge stay off, does any
  quote go DELAYED (a Yahoo 429 shows up as a stale row whose age grows)?
  Note the Vercel invocation count for the day (Usage tab) against the
  ~5,000/day estimate in deployment.md §4.4.
- First real trade in a session (queued or live), then
  `npm run db:snapshot -- production` (progress.md Buffer row "Tue 13").
- Open question 4: decide on an external `workflow_dispatch` trigger
  (cron-job.org → GitHub API, fine-grained token with `actions:write`) for
  `automation.yml` at 15:40 IST, so the square-off runs when no tab is open.
- Open question 3: `gh workflow run sync-instruments.yml` once.
- Open question 2 (closed, but yours to confirm): one Kite side-by-side glance
  at an LTP; if BSE looks behind, note the measured lag in DECISIONS.
- Code, small: Playwright in CI (BACKLOG) — `TEST_DATABASE_URL` secret +
  cached Chromium, `test:e2e` on release tags only.
- Fallback: skip the CI wiring; the watch and the trigger are the point.

### Sprint 2 — Corporate-action hardening and bracket orders

Goal: the ex-date bug class cannot recur; a bracket is one submit.

- Corporate actions: the `opened_at < ex_date` filter (if Sprint 0 did not
  land it), plus: an ingest floor (only events with ex-date ≥ the earliest
  open position's day), a "record only, do not apply" path for actions older
  than every position, an `applied_at` audit view on the settings page, and
  the two integration tests named in §2.1. BSE-listed scrips: Yahoo `.BO`
  events parity test with a captured fixture like `reliance-events-2y.json`.
- Bracket order (Charter §5, BACKLOG "limit orders, bracket orders"): the plan
  is already enforced by the automation, so a bracket is UI + validation: a
  "BO" toggle in the trade window that makes SL and target required, shows
  R:R before submit, and tags the entry order `order_type BO` for history.
  No new execution code.
- Order from the chart at a price: the chart's B/S at the crosshair price
  opens the window with Type LMT and the limit prefilled (BACKLOG "chart,
  next steps" first item; `PriceChart` already has the crosshair).
- Tests: unit for the BO validation, E2E for the BO submit and the chart
  gesture; scenarios `order-bracket`, `chart-limit-from-crosshair` in
  `lib/dev/scenarios.ts` with `status: 'ready'`.
- Fallback: ship the corporate-action hardening alone; BO is a UI sprint on
  its own if needed.

### Sprint 3 — MIS leverage and short selling (decision 23)

Goal: sell-first MIS with margin, squared off like any MIS.

- Schema is ready (`positions.quantity < 0` convention per BACKLOG). Add
  `charge_profiles.mis_multiplier` (default 5) via migration `0004`; margin
  block = turnover ÷ multiplier in the ledger (`MARGIN_BLOCK` /
  `MARGIN_RELEASE` rows, append-only), buying power on the trade window.
- `placeMarketOrder`: SELL without a holding under MIS opens a short; BUY
  closes it; P&L sign and DP (none for intraday) handled; the square-off
  closes shorts by buying.
- `triggers.ts`: `StopPlan.side: 'LONG' | 'SHORT'` — a short's stop is on the
  bar *high*, fill at max(stop, open) + slippage; target on the low, exact.
  `evaluateStop` was written with this in mind (the `side` field exists).
- Tests first: charge cases for intraday short (STT sell-side only still
  applies), triggers for shorts, integration for open/close/square-off of a
  short, scenario `mis-short-squareoff`.
- Fallback: leverage without shorts (margin block only) is a complete,
  shippable half.

### Sprint 4 — Analytics you can see

Goal: the analytics page becomes the dashboard the charter describes.

- Equity curve and drawdown drawn with Lightweight Charts (already a
  dependency): `computeAnalytics().curve` → area series; buckets as simple
  bar lists (no chart lib needed).
- `daily_snapshots` job: the `automation.yml` 16:10 run writes one row per
  user per trading day (equity, cash, open P&L); drawdown and the
  "benchmark vs NIFTY" line come from snapshots + `^NSEI` daily candles
  (Yahoo chart endpoint works for indices).
- Dashboard "five numbers" pull from the cache, not recomputed.
- Tests: unit for snapshot maths, integration for the job's idempotency
  (run twice, one row), E2E for the charts drawing (`data-ready` pattern from
  `chart.spec.ts`).
- Fallback: skip the benchmark; snapshots + curve are the value.

### Sprint 5 — Data robustness and the phase-2 charges

Goal: the feed can misbehave without the book being wrong.

- Yahoo backoff: on 429 mark the instrument "cooling" for 60 s in memory so a
  burst of stale rows does not hammer the endpoint; test with a fixture that
  returns 429 once. Consider the `v7/finance/quote` batch endpoint with a
  crumb (one call for N symbols) — only if 429s are seen in Sprint 1.
- T+1 settlement (decision 24): `SETTLEMENT_CREDIT` ledger rows for delivery
  sells credit cash on T+1, buying power shows "settled / unsettled".
- Phase-2 charges (BACKLOG): demat AMC as a monthly ledger row from the
  housekeeping job; negative-balance interest — decide whether to model.
- Holiday list 2027 (NSE publishes in December): `holidays-2027.ts`,
  `syncHolidays()` over both years.
- Contract-note aggregation of STT / stamp duty (BACKLOG, needs your real
  note with several small trades — `docs/reference-materials.md` §1).
- Fallback: backoff + T+1 first; the rest are independent items.

### Sprint 6 — Replay, tooling, polish

- `ReplayProvider` + `ScaledClock` wiring: replay a captured day at 10× in
  dev (`npm run dev:market` exists; extend to a recorded session).
- Chart drawing tools / moving averages (library work on `PriceChart`).
- PWA install exercised on a phone (progress row 16 note).
- Dev toolbar completion; `tv.chargesSeen` to `users` if it should follow
  the account.
- Fallback: any one item; this sprint is a menu.

---

## 4. Answers recorded during the session

**Why queued orders did not execute at the open** — see §1.2 item 1. The
finance concept, for the record: a real AMO is released to the exchange at
09:00 and fills in the 09:15 opening auction at the discovered open, not at
the last close or the 09:15 LTP. TradeVector reproduces that: the fill uses
the session's `day_open_paise` once the feed shows a today's quote after
09:15, at `quote_time` 09:15:00, order type MARKET, `fill_method amo_open`.
Nothing was missing conceptually; the trigger never ran on production.

**Live prices — what "fastest we can afford" came to** — 5 s. The feed has
no push and moves by the second; the quote cache TTL is now 5 s so a 5 s
tick always sees a new read; each tick is one Vercel invocation (~110k/month
for a tab open every session, a tenth of Hobby's 1M); Yahoo sees at most one
call per scrip on screen per 5 s regardless of tabs or users because
`price_cache` is shared. Sub-second would be spend for nothing. Default 15 s.
Per browser, like the theme, so a phone can be slower than a desk.

**DELAYED badge** — measured near-live on production (source time 12:57:02
for a fetch at 12:57:06); the badge is now age-gated at 120 s. The legal
disclaimer in `components/disclaimer.tsx` still says "delayed ~15 minutes" —
that sentence is a legal-posture choice (`docs/legal.md`), left for you to
reword or keep.
