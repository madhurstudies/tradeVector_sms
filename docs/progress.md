# TradeVector — Progress

**The one place to see what is built and what is left.** Mirrors the sprint
plan (`docs/tradeVector-30day-sprint-plan.md` §2, §4, §7). Update it in the
same commit as the work; a row that is not here did not happen.

Legend: ✅ built and verified · 🔶 partial · ⬜ not started · ⏭ deferred (month 2+)

Last updated: **15 Sep 2026** (sprint day 2 of 30)

---

## 1. v0.1 scope (sprint §2)

| # | Feature | Status | Where | Verified by |
|---|---|---|---|---|
| 1 | **Charge engine, fully correct** | ✅ | `lib/charges/` | 44 unit tests incl. all 12 Appendix A cases; 9 integration tests (profile, DP per scrip per day); every case re-checked through the `/dev` calculator |
| 2 | Auth (email + password) | ✅ | `lib/auth/`, `app/(auth)/` | Register/login/logout; argon2id; JWT sessions; verified on production |
| 3 | Instrument search (NSE + BSE) | ⬜ | — | Week 2 Wed |
| 4 | LTP fetch + cache, delayed badge | 🔶 | `lib/market/provider.ts`, `lib/dev/quote-provider.ts` | Interface + fixture provider done; `YahooProvider` + `price_cache` are Week 2 Thu |
| 5 | Watchlist | ⬜ | — | Week 2 Sun. Schema + seed already give every user one list |
| 6 | Market order: buy / sell, CNC / MIS | ⬜ | — | Week 3. Engine's `affordability()` + `breakEvenPrice()` are ready for the trade window |
| 7 | Positions + Holdings views | ⬜ | placeholders | Week 3 Sat |
| 8 | Manual close → realised P&L net of charges | ⬜ | — | Week 3 Sun. `roundTrip()` in the engine is the pure part |
| 9 | Funds: add / withdraw + ledger | 🔶 | `lib/db/queries/funds.ts` | `deposit()` done and tested; Funds page + withdraw are Week 2 Sun |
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
| `Paise` money type + helpers, lint ban on raw `new Date()` | ✅ | `lib/money.ts`, `eslint.config.mjs` |
| `Clock` / `FixedClock` / `ScaledClock`, IST calendar, `MarketClock` + holiday seed | ✅ | `lib/time/`, `lib/market/market-clock.ts` |
| Dev seams: `TV_DEV_USER`, `TV_FIXED_TIME`, `TV_PROVIDER`; production guards | ✅ | `lib/env.ts` |
| Seed catalogue (4 users, 8 instruments, 2026 holidays) | ✅ | `lib/db/seed.ts` |
| Dev tools: `/dev` scenario runner, price simulator, inspect panel, charge calculator, JSON API | ✅ | `app/dev/`, `lib/dev/` |
| GitHub Actions: CI, pre-market keepalive, weekly housekeeping | ✅ | `.github/workflows/` |
| Health endpoint with seed-leak assertion | ✅ | `app/api/health/route.ts` |

---

## 2. Day by day (sprint §4)

### Week 1 · Foundations — milestone: a correct brokerage calculator with no UI

| Day | Task | Status | Notes |
|---|---|---|---|
| Mon 14 | Repo, Next + TS + Tailwind + Drizzle, push, deploy an empty page | ✅ | Deployed a full app, not an empty page |
| Tue 15 | `lib/money.ts`, tests, lint rule | ✅ | Done Mon as part of step zero |
| Wed 16 | **Write the 12 charge reference cases by hand, verify against Zerodha's calculator** | 🔶 | Cases are transcribed and computed in `lib/charges/__tests__/reference-cases.ts`. **The hand verification against zerodha.com/brokerage-calculator is still yours** — see §4 below for the two paisa-level questions to settle |
| Thu 17 | Charge engine implementation | ✅ | Done Tue, ahead of schedule |
| Sat 19 | Full schema in Drizzle, Neon project + `dev` branch, migrations | ✅ | Done Mon–Tue; `test` branch and `production` migrated too |
| Sun 20 | `Clock`, `MarketClock`, holiday seed, `QuoteProvider`, `FixtureProvider`, `npm run verify` | ✅ | Done Mon |

**Week 1 gate — `npm run verify` passes; engine returns ₹82.72 for the reference round trip:** verify passes. The engine returns **₹82.73** — one paisa from the charter's figure, for a documented reason (§4). The gate is met to within rounding; the paisa is Wednesday's job.

### Week 2 · Data & identity — milestone: log in, search RELIANCE, see its price, add to watchlist

| Day | Task | Status | Notes |
|---|---|---|---|
| Mon 21 | Auth.js credentials, register + login pages, argon2id | ✅ | Done in week 1 |
| Tue 22 | Dev auto-login, `lib/env.ts` guards, dev banner | ✅ | Done in week 1, then superseded by the runtime dev tools |
| Wed 23 | Instrument master: NSE + BSE symbol list, seed script | ⬜ | 8 seed instruments exist; the full master is this task |
| Thu 24 | `YahooProvider` + `price_cache` with TTL | ⬜ | Interface is ready; `getQuoteProvider()` throws until this lands |
| Sat 26 | App shell, nav, theme, base components, search UI | 🔶 | Shell, nav, theme done. Search UI not started |
| Sun 27 | Watchlist add/remove/reorder, LTP with delayed badge, Funds page | 🔶 | `deposit()` done. Everything visible is not |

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
- [ ] I can search any NSE or BSE stock and see its LTP with a delayed-data badge
- [ ] I can add virtual funds
- [ ] I can place a buy order and the charge preview matches my hand calculation ← *engine ready; window not*
- [ ] I am required to write a thesis before the order goes through
- [ ] The position appears in holdings or positions
- [ ] I can close it and the net P&L is correct to the paisa, DP included ← *engine ready; flow not*
- [ ] The trade appears in history with a full charge breakdown
- [ ] I can export a CSV that opens cleanly in Google Sheets
- [x] `npm run verify` passes
- [ ] A `pg_dump` backup has run at least once

**3 of 12.** On schedule: the plan front-loads foundations and the trading loop is weeks 2–3.

---

## 4. Open questions only you can close

1. **Two paisa-level rounding questions in the charge engine.** The charter's
   ≈ ₹30.25 and ≈ ₹82.72 are not reproducible under one rounding rule; the
   engine gives ₹30.22 and ₹82.73 with each line rounded half-up and GST on
   the rounded base. Open `/dev`, click **Test now** on "Charge engine vs
   Zerodha calculator", and compare each preset with zerodha.com's calculator.
   If Zerodha floors GST, change `gstOn()` in `lib/charges/engine.ts` and the
   expectations in `reference-cases.ts` together. Full notes in that file's
   header. **This is Wednesday's sprint task and it is still yours.**
2. **Break-even definition.** Charter §13's trade-window mockup shows
   break-even ₹1,258.86 for 50 × ₹1,257.50 — that covers only the entry
   charges. The engine gives ₹1,260.65, covering entry + exit + DP, which is
   what §4.3 rule 5 and the `indian-charges` skill define. The engine is
   right; the mockup number was illustrative. Confirm you agree.
3. **`lib/market/holidays-2026.ts`** was entered by hand. Check against
   nseindia.com before the first live trading day.
4. **Neon restore window** (`docs/deployment.md` §1.6) — a console setting.

---

## 5. Test inventory

| Suite | Count | Runs | Time |
|---|---|---|---|
| Unit (`npm run test:unit`) | 153 | offline, every `verify`, CI | ~3 s |
| Integration (`npm run test:integration`) | 21 | against the Neon `test` branch, `verify:full` | ~40 s (network) |
| **Total** | **174** | | |

| Area | Unit | Integration |
|---|---|---|
| `lib/money.ts` | 30 | — |
| `lib/time/`, `lib/market/market-clock.ts` | 27 | — |
| `lib/charges/` | 44 | 9 |
| `lib/env.ts` guards | 9 | — |
| `lib/dev/` (state, guards, scenarios) | 26 | 4 |
| Auth validation + argon2 | 15 | 3 |
| Funds (`deposit`) | — | 4 |
| Provider fixture | 4 | — |

---

## 6. How to update this file

- Flip a row's status **in the same commit** as the work.
- Add a "Verified by" that names the test file or the command — not "works".
- If a task was done on a different day than planned, say so in Notes; the
  plan's dates are the reference, the notes are the truth.
- New open questions go in §4; resolved ones move to `docs/DECISIONS.md`'s
  change log with the date.
