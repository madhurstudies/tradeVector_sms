# Notes for tomorrow-you

Sprint plan §5 rule 3: one line before you stop. Newest at the top.

---

## 2026-09-16 — Week 2 done: instruments, Yahoo, watchlist, funds

**Done.** `verify:full` green: 249 tests (26 files). Week 2 gate met in the
running app: search → price → watchlist → ₹5,00,000 added.

- Instrument master from the exchanges' own lists (7,596 rows, 2.1 MB),
  weekly `sync-instruments.yml`. TATAMOTORS is now TMPV (demerger) — the
  seed had a dead ticker; Charter §6 was right to worry.
- `YahooProvider` on the crumb-free `chart` endpoint; `price_cache` 60 s
  live / 6 h closed; stale row served if Yahoo fails. Every price shows
  its source time, age and a DELAYED badge (`components/quote-cell.tsx`).
- Watchlist: search (debounced server function), add/remove/move,
  auto-refresh only while live + visible. Funds: deposit/withdraw forms,
  append-only ledger, no overdraft.
- Dev tools: "switch to yahoo" on /dev for real quotes locally.

**Open:** Yahoo's `.NS` quote time equals wall-clock during the session —
compare one price with Kite to learn the true lag (`docs/progress.md` §4).
Run `gh workflow run sync-instruments.yml` once so production has the
master. **Next:** Week 3 — trade window, charge preview, order placement.

---

## 2026-09-15 (night) — legal posture, sign-up gate, rates watch

**Done.** `docs/legal.md` written. Production registration now CLOSED unless
`SIGNUP_INVITE_CODE` is set on Vercel (it is not — your account already
exists; nobody else can register). Disclaimer footer on every page.
`rates-watch.yml` runs Mondays: reads Zerodha's charges page, calculator
script and the holiday calendar, fails loudly (email) if any figure differs
from our defaults. Never changes a number — rates are snapshotted per trade.
First run: all three sources agree. Reference: `reference/*.md` checked the
charges-page PDF and the sample contract note; both match the engine.

**Next:** Week 2 Wed — instrument master (NSE `EQUITY_L.csv` + BSE scrip
list, both verified reachable), with `tick_paise` and series/group per
decisions 1, 2, 4.

---

## 2026-09-15 (evening) — Week 1 closed: engine verified against Zerodha's source

**Done.** `npm run verify:full` green: 202 tests (179 unit, 23 integration).
Week 1 gate met exactly — `roundTrip()` returns **₹82.72** for the charter's
reference trade. Migration `0001` applied to dev, test and production.

**What Wednesday's task actually found.** Instead of typing presets into
zerodha.com's calculator, I read the calculator's JavaScript
(`zerodha.com/static/js/brokerage.js`). Three of its rules differ from the
charter's prose, and they are why "≈ ₹30.25" and "≈ ₹82.72" never agreed:

- STT and stamp duty are `Math.round`ed to the **rupee** after the paisa step.
- NSE has an **IPFT** levy (₹10/crore) rounded on its own and added to the
  exchange line. BSE has none. New profile column `ipft_nse_bps`.
- GST is rounded to the nearest paisa on the rounded lines — what we had.

With those, every Appendix A case equals the calculator to the paisa, and
the charter's ₹917.28 net is reproduced exactly. Its ₹30.25 example is
simply pre-IPFT (live: ₹30.34). Transcription and rules: header of
`lib/charges/__tests__/reference-cases.ts`.

**Also closed today:**

- Tuesday's lint rule — raw arithmetic on `*Paise` names, `Math.round` on
  them and `as Paise` are lint errors outside `lib/money.ts`. Four new
  helpers (`roundToUnit`, `roundToRupee`, `divCeil`, `ratioBps`) replaced the
  seven sites it flagged. `tests/unit/lint-money.test.ts` runs the real
  config against snippets.
- The holiday list was wrong in 6 of 17 rows (Holi, Bakri Eid, Ganesh
  Chaturthi, Diwali on the wrong day; Jan 15 and Moharram missing; three
  weekend dates). Verified against the exchange calendar; `syncHolidays()`
  now replaces the year on seed and on weekly housekeeping, so production
  self-corrects. Unit test refuses weekend dates.

**Next:** run `gh workflow run housekeeping.yml` once so production gets the
holiday table (or wait for Sunday). Then Week 2: instrument master,
`YahooProvider`, search, watchlist, Funds page. Thu 17 – Sun 20 are free.

---

## 2026-09-15 — Charge engine, dev tools, production deploy

**Done.** `npm run verify:full` green: 174 tests (153 unit, 21 integration).
Production live at tradevector-rosy.vercel.app; real account created there.

**Built today:**

- `lib/charges/` — the engine. `calculateCharges`, `roundTrip`,
  `breakEvenPrice`, `affordability`, `estimateSlippage`; profile resolution
  from the DB; `hasDpBeenChargedToday` keyed on ISIN. All 12 Appendix A cases
  pass line by line. Rounding policy is documented in `engine.ts`.
- `/dev` — scenario runner, price simulator, inspect panel, charge calculator
  with the Appendix A presets, JSON API at `/dev/api`. `docs/dev-tools.md`.
- `docs/progress.md` — built vs left, mirrored on the sprint plan. Update it
  in the same commit as the work.

**Next (Wed 16, your task):** open `/dev` → "Charge engine vs Zerodha
calculator" → compare every preset with zerodha.com/brokerage-calculator.
Two paisa-level rounding questions need the calculator to settle — see the
header of `lib/charges/__tests__/reference-cases.ts`. Then week 2 starts:
instrument master (Wed 23 in the plan, but Thu 17 is free now).

**Decisions made here that were not in DECISIONS.md:**

- GST is computed on the ROUNDED brokerage + exchange + SEBI lines so the
  displayed breakdown adds up on a pocket calculator. One place to change.
- Break-even covers entry + exit + DP (Charter §4.3 rule 5), not entry only
  (the §13 mockup's number).
- DP day-aggregation is keyed on ISIN, not instrument id: RELIANCE on NSE and
  BSE is one scrip in the demat account.
- Dev-tools state is one shared file per `next dev` process, not per-browser.

---

## 2026-09-14 — Step zero: foundations + auth + dashboard

**Done.** `npm run verify` green (81 unit tests offline, +4 integration when a
test DB is set). Production build passes.

**Built, in dependency order:**

- `lib/money.ts` — `Paise` branded type, `bpsOf`, `cappedBpsOf`, DB and display
  boundaries. 30 tests. This is the floor the charge engine sits on.
- `lib/time/` — `Clock` / `FixedClock` / `ScaledClock`, IST calendar helpers.
  ESLint bans `new Date()` everywhere but `clock.ts`; verified the rule fires.
- `lib/market/market-clock.ts` — sessions, holidays, `tradingDayIST()`.
- `lib/db/schema.ts` — **the complete Charter §9 schema**, including columns for
  deferred features (`planned_sl_paise`, `r_multiple`, `emotion_pre`, …), plus
  `analytics_cache`, `job_runs`, and `is_seed_data` everywhere.
- Auth: Auth.js v5 + argon2id, register / login / logout, JWT sessions.
- Dashboard, nav, theme toggle, dev banner, placeholder routes.
- `scripts/jobs/` + three GitHub Actions workflows.
- `docs/deployment.md` — Neon + Vercel setup, and the two free-tier questions.

**Next (sprint Week 1, Tue 15 Sep):** `lib/money.ts` is already done, so Tuesday
is free. Use it to pull Wednesday forward: **write the 12 charge reference cases
by hand** (Charter Appendix A), computed on paper, checked against Zerodha's
calculator. No code. Then Thursday's engine implementation has something to
iterate against.

**Decisions made here that were not in DECISIONS.md:**

- postgres.js as the single driver for app, jobs and tests — transactions work
  everywhere, one code path. (`@neondatabase/serverless` was installed then
  removed; its HTTP driver cannot do transactions, which order placement needs.)
- Login validates the email loosely, registration strictly. The fixture
  catalogue's `@local` addresses are not valid emails and must still be able to
  sign in. See the comment in `lib/auth/validation.ts`.
- `/api/health` is outside the auth gate so an uptime check can reach it.

**Two doc corrections found — see `docs/deployment.md` §7:**

1. The 10-second Vercel Hobby timeout that Appendix C §C.4 is built around is
   out of date. Hobby is now 300 s with Fluid compute (default for new
   projects). The jobs-in-Actions design still stands, for better reasons.
2. Neon Free also caps **compute at 100 CU-hours/month**, which Appendix C does
   not mention. That is the limit an always-on keepalive would hit — not
   storage.

**Not verified, needs your eyes:**

- `lib/market/holidays-2026.ts` — I entered the NSE 2026 dates by hand. Check
  them against nseindia.com before the first live trading day.
