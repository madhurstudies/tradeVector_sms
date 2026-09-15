# Notes for tomorrow-you

Sprint plan §5 rule 3: one line before you stop. Newest at the top.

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
