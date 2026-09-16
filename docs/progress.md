# TradeVector — Progress

**The one place to see what is built and what is left.** Mirrors the sprint
plan (`docs/tradeVector-30day-sprint-plan.md` §2, §4, §7). Update it in the
same commit as the work; a row that is not here did not happen.

Legend: ✅ built and verified · 🔶 partial · ⬜ not started · ⏭ deferred (month 2+)

Last updated: **16 Sep 2026** (sprint day 3 of 30) — Weeks 1 and 2 complete

---

## 1. v0.1 scope (sprint §2)

| # | Feature | Status | Where | Verified by |
|---|---|---|---|---|
| 1 | **Charge engine, fully correct** | ✅ | `lib/charges/` | 48 unit tests incl. all 12 Appendix A cases, each equal to Zerodha's calculator **to the paisa** (verified against its source, `brokerage.js`); 9 integration tests (profile, DP per scrip per day); every preset re-rendered through `/dev` |
| 2 | Auth (email + password) | ✅ | `lib/auth/`, `app/(auth)/` | Register/login/logout; argon2id; JWT sessions; verified on production |
| 3 | Instrument search (NSE + BSE) | ✅ | `lib/market/instrument-master.ts`, `lib/db/queries/instruments.ts`, `scripts/jobs/sync-instruments.ts` | 7,596 instruments (NSE 2,571 EQ/BE/BZ + BSE 5,025) from the exchanges' public lists; weekly sync; ticker-prefix then company-name search, NSE first; trade-for-trade and non-tradeable groups labelled with the reason. 15 unit + 1 integration test |
| 4 | LTP fetch + cache, delayed badge | ✅ | `lib/market/yahoo.ts`, `lib/market/quotes.ts`, `components/quote-cell.tsx` | Yahoo `chart` endpoint (no crumb), prices in paise, `quoteTime` = exchange time; `price_cache` 60 s live / 6 h closed, stale row served if Yahoo fails; every price shows source time + age + DELAYED. 8 + 3 unit, 2 integration tests; live quote verified in the dev app |
| 5 | Watchlist | ✅ | `lib/db/queries/watchlist.ts`, `app/(app)/watchlist/` | add (idempotent) / remove (owner-scoped) / move; search with debounce; auto-refresh every 60 s only while live and visible. 1 integration test; scenario `watchlist-search` ready |
| 6 | Market order: buy / sell, CNC / MIS | ⬜ | — | Week 3. Engine's `affordability()` + `breakEvenPrice()` are ready for the trade window |
| 7 | Positions + Holdings views | ⬜ | placeholders | Week 3 Sat |
| 8 | Manual close → realised P&L net of charges | ⬜ | — | Week 3 Sun. `roundTrip()` in the engine is the pure part |
| 9 | Funds: add / withdraw + ledger | ✅ | `lib/db/queries/funds.ts`, `app/(app)/funds/` | `withdraw()` with `FOR UPDATE`, no overdraft, signed ledger row; page with both forms and the append-only ledger. 4 + 1 integration tests; scenario `funds-add-withdraw` ready |
| 10 | Journal capture at entry | ⬜ | schema only | Week 3 Wed. `journal_entries` table exists with every column |
| 11 | Trade history table | ⬜ | — | Week 4 Mon |
| 12 | CSV export | ⬜ | — | Week 4 Tue |
| 13 | Settings → charge profile + DP toggle | 🔶 | `lib/charges/profile.ts` | Profile resolution done; a profile edit flows to the engine (tested). Editor UI is Week 4 Wed |
| 14 | Dark / light theme | ✅ | `components/theme-toggle.tsx` | light / dark / system, no flash |
| 15 | Responsive to 380 px | 🔶 | app shell | Bottom tab bar + single column exist; the Week 4 Sat pass is still owed |
| 16 | PWA installable | 🔶 | `app/manifest.ts`, icons | Manifest + icons done; service worker is Week 4 Sun |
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
| Mon 28 | Trade window UI | ⬜ |
| Tue 29 | Live charge preview + break-even in the trade window | ⬜ — engine side is done: `calculateCharges`, `breakEvenPrice`, `estimateSlippage`, `affordability` |
| Wed 30 | Journal fields in the trade window | ⬜ |
| Thu 1 Oct | Order placement server action, atomic transaction, integration test | ⬜ |
| Sat 3 | Positions + Holdings views, unrealised P&L, close flow | ⬜ |
| Sun 4 | Exit path: realised P&L net of charges, DP day-aggregation, ledger | ⬜ — `hasDpBeenChargedToday()` and `roundTrip()` are done |

### Week 4 · Record & ship

| Day | Task | Status |
|---|---|---|
| Mon 5 | Trade history table | ⬜ |
| Tue 6 | CSV export | ⬜ |
| Wed 7 | Settings → charge profile editor, DP toggle, slippage | ⬜ |
| Thu 8 | Five headline numbers | 🔶 — dashboard already shows cash, net P&L, charges, positions, holdings against an empty ledger |
| Sat 10 | Responsive pass | ⬜ |
| Sun 11 | PWA service worker, empty/error/loading states | 🔶 — manifest + icons + empty states done |

### Buffer · Launch

| Day | Task | Status |
|---|---|---|
| Mon 12 | Deploy to production, env vars, smoke test | ✅ — **done 15 Sep** |
| Tue 13 | Create real account, add funds, log first trade, `pg_dump` backup | 🔶 — account created on production. Funds and first trade wait on weeks 2–3. Backup script exists (`npm run db:snapshot`), not yet run |

---

## 3. Definition of done (sprint §7)

- [x] Deployed at a public URL over HTTPS
- [x] I can log in from my phone
- [x] I can search any NSE or BSE stock and see its LTP with a delayed-data badge
- [x] I can add virtual funds
- [ ] I can place a buy order and the charge preview matches my hand calculation ← *engine ready; window not*
- [ ] I am required to write a thesis before the order goes through
- [ ] The position appears in holdings or positions
- [ ] I can close it and the net P&L is correct to the paisa, DP included ← *engine ready; flow not*
- [ ] The trade appears in history with a full charge breakdown
- [ ] I can export a CSV that opens cleanly in Google Sheets
- [x] `npm run verify` passes
- [ ] A `pg_dump` backup has run at least once

**5 of 12.** Ahead of schedule: weeks 1 and 2 done by sprint day 3; the trading loop (week 3) is next.

---

## 4. Open questions only you can close

1. **Neon restore window** (`docs/deployment.md` §1.6) — a console setting.
2. **How delayed is Yahoo, really?** During the session Yahoo's quote time for
   `RELIANCE.NS` equals the wall clock to the second. Either NSE data on Yahoo
   is near-live now, or the timestamp is Yahoo's processing time on a delayed
   price. Open the watchlist and Kite side by side once and compare the LTP;
   if they match, the DELAYED badge can become an honest "as of hh:mm" and
   intraday simulation is far more honest than Charter §3 feared.
3. **Sync production's instruments** once: `gh workflow run sync-instruments.yml`
   (it runs Sundays otherwise). The holiday table was synced 15 Sep.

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

## 5. Test inventory

| Suite | Count | Runs | Time |
|---|---|---|---|
| Unit (`npm run test:unit`) | 179 | offline, every `verify`, CI | ~4 s |
| Integration (`npm run test:integration`) | 23 | against the Neon `test` branch, `verify:full` | ~40 s (network) |
| **Total** | **202** | | |

| Area | Unit | Integration |
|---|---|---|
| `lib/money.ts` | 34 | — |
| `lib/time/`, `lib/market/market-clock.ts`, holiday list | 29 | 2 (`syncHolidays`) |
| `lib/charges/` (48 incl. all 12 Appendix A cases, each equal to Zerodha's calculator) | 48 | 9 |
| ESLint money rule (`lint-money.test.ts`) | 8 | — |
| `lib/env.ts` guards | 6 | — |
| `lib/dev/` (state, guards, scenarios) | 28 | 4 |
| Auth validation + argon2 | 18 | 4 |
| Funds (`deposit`) | — | 4 |
| Provider fixture | 5 | — |

---

## 6. How to update this file

- Flip a row's status **in the same commit** as the work.
- Add a "Verified by" that names the test file or the command — not "works".
- If a task was done on a different day than planned, say so in Notes; the
  plan's dates are the reference, the notes are the truth.
- New open questions go in §4; resolved ones move to `docs/DECISIONS.md`'s
  change log with the date.
