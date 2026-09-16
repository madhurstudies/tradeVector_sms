# Backlog

Sprint plan §6: when you catch yourself scope-creeping, write it here and move
on. Month two exists.

---

## Deferred by the sprint plan (month 2+)

- Automated SL/TP + candle reconstruction
- Limit orders, bracket orders
- Full analytics dashboard + behavioural metrics
- Benchmark vs NIFTY
- Corporate actions handling
- Auto square-off job
- `ReplayProvider` + `ScaledClock` wiring
- Playwright E2E
- Full dev toolbar

## Noticed while building the trade window and order placement

- **After-market orders (AMO) / QUEUED state.** v0.1 refuses outside
  09:15–15:30 (DECISIONS 2026-09-16). Needs a job that fills queued orders
  at the next open with a reconstructed price — the month-2 candle work.
- **Sell-first MIS (short selling) and MIS leverage** land together
  (decision 23): margin = turnover ÷ multiplier, square-off penalty, the
  `positions.quantity < 0` convention.
- **Auto square-off job at 15:20** (decision 26, ~6 h): close every open MIS
  position at the day's last price with the ₹50 + GST penalty (Charter §4.4),
  from `scripts/jobs/`. Until then `/positions` flags overnight MIS in red.
- **Exit reason as a tag.** The SELL window captures the exit reason as free
  text (`thesis` on the exit order); `positions.exit_reason` is always
  `MANUAL`. Infer `SL_HIT` / `TP_HIT` when the fill is through the plan, or ask.
- **Order modifications table** is unused: with market orders only there is
  nothing to modify. Wire it when limit/SL orders arrive (moving a stop must
  leave a row).
- **Server action over plain HTTP.** The React form-action wire encoding
  (`$ACTION_REF_*`, `$ACTION_*:n`) could not be reproduced with curl in a
  reasonable time; the action is tested by calling it directly with FormData
  (`tests/integration/trade-action.test.ts`). A Playwright smoke test would
  close the last gap between the button and the transaction.
- **Charges-expanded counter** lives in `localStorage` (`tv.chargesSeen`);
  Charter §13 says "first 20 times". Move to `users` if it should survive
  a new browser.

## Noticed while building the charge engine

- **Charter §4.4 phase-2 charges** — auto square-off penalty (₹50 + GST),
  demat AMC, negative-balance brokerage. `charge_profiles` already has
  `squareoff_penalty_paise`; the engine does not read it yet. Belongs with
  the auto square-off job (month 2).
- **STT and stamp duty round per leg here; the contract note rounds on an
  aggregate.** Zerodha's sample note rounds per trade (both legs), a real
  note shows one figure for the day. Each small trade can differ by ≤ ₹0.50
  (`reference/sample-contract-note.md` §A has a concrete ₹1 case). Design if
  it ever matters: like DP, query today's exact statutory base for the user,
  charge `roundToRupee(prior + this) − roundToRupee(prior)` — day totals
  come out exactly rupee-rounded with append-only trade rows. Needs a real
  note with several small trades to know the grouping (per scrip-day or per
  note) first.
- **Delivery brokerage minimum ₹0.01 per contract note** (zerodha.com/charges
  disclaimer). One paisa per day with any delivery trade. Immaterial; noted
  so nobody "discovers" it later.
- **Holiday list for 2027** — NSE publishes in December. Add
  `holidays-2027.ts`, extend `syncHolidays()` to take both years, run
  housekeeping. The unit test refuses weekend dates and duplicates.
- **Charge calculator presets import from `lib/charges/__tests__/`.** Fine
  for a dev-only page, but if the reference cases ever grow a vitest import
  the page will break. Keep that file data-only.

## Noticed while scaffolding

- **`candles` table needs a retention policy from day one.** It is the only
  table with growth that can actually hit the 0.5 GB Neon cap — roughly 37 KB
  per instrument per trading day. See `docs/deployment.md` §5.3 before building
  it.
- **LTP polling must stop when the market is closed and when the tab is
  hidden.** `MarketClock.isOpen()` plus the Page Visibility API. An overnight
  polling loop is the one realistic way to burn the 100 CU-hour budget.
- Service worker / Serwist is not wired up yet — the manifest and icons exist,
  so the PWA is half-done. Week 4 Sunday in the plan.
- `charge_breakdowns.profile_version` references `charge_profiles.version`, not
  its `id`. Fine for v1 (one active profile per user), but if profile history
  ever matters, reference the id.
- Seed catalogue only covers the four fund-state users. `intraday@`,
  `holdings@`, `bracket@`, `analytics@`, `split@` need the trading engine first
  — seeding positions by hand would create rows the real code path never
  produces.
