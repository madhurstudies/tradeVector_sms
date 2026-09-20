# TradeVector — Dev Tools

**`http://localhost:3000/dev`** — only exists under `next dev`. A real 404
everywhere else, including Vercel previews.

This is Appendix D §D.8 (the dev toolbar) built around §D.9 (the scenario
catalogue): task-first ("test the empty dashboard") rather than knob-first
("set the user, set the time, navigate").

---

## 1. Opening it

### Step by step

1. **Open a terminal in the project folder.**

   ```bash
   cd ~/projects_and_paths/tradeVector_sms
   ```

2. **Check `.env.local` points at your `dev` branch** — never `production`.
   The dev tools can deposit funds and reseed; you want that on the branch
   that is meant to be thrown away.

   ```bash
   grep -oE '@ep-[a-z]+-[a-z]+' .env.local | head -1
   # dev = @ep-proud-hat · test = @ep-orange-term · production = @ep-crimson-tree
   ```

3. **Start the dev server.**

   ```bash
   npm run dev
   ```

   Wait for `✓ Ready` (about 3 seconds). Leave this terminal open — the server
   runs as long as it does. `Ctrl+C` there stops it.

4. **Open the portal in a browser.**

   ```
   http://localhost:3000/dev
   ```

   You should see a page with a **red top border** and `DEV TOOLS` in the
   header. The red border is deliberate: this page can never be mistaken for
   the real app.

That is all. No login — you use this page to *choose* who you are.

### First run: see the whole loop in two minutes

1. Under **Now testing**, find **Broke account** → **Test now**.
   You land on `/dashboard` as `broke@local` showing **₹500.00**, with a red
   DEV MODE banner naming the scenario. Tick the card's checklist against what
   you see.
2. Click **dev tools** in that banner to come back.
3. **World → Clock → holiday**. The badge reads "Market holiday". Click
   **Dashboard** in the header — the app's own badge shows the same thing.
   That is the clock seam changing with no restart.
4. **Prices → RELIANCE → +2%**. LTP moves to 1,282.65 and the Change column
   turns green. (Nothing in the app *shows* prices until week 2, but the
   provider is already serving this.)
5. **World → User → "— none (real login) —" → switch**, then **Login** in the
   header. This is the genuine Auth.js form. Every seed user's password is
   `tradevector-dev-password`; try a wrong one first to see the error.
6. **World → reset db** whenever you want the seeded world back.

### If something is off

| You see | Cause | Fix |
|---|---|---|
| `404` on `/dev` | The server is not running under `npm run dev`, or you are on the Vercel URL | It only exists on `localhost` under `next dev` — by design (§7) |
| "Dev user X does not exist in this database" | The dev branch has not been seeded | **reset db** on `/dev`, or `npm run db:seed` |
| "Refusing: this database holds N non-seed user(s)" on reset | You registered an account by hand on the dev branch | Delete that row, or point `.env.local` at a fresh Neon branch — see §7 |
| Port 3000 already in use | Another process holds it | `npm run dev -- --port 3001` and use that port |
| A change on `/dev` does not show on the dashboard | Browser back-button cache | Use a link, not the back button, or hard-refresh |
| Prices you set do not appear anywhere in the app | Nothing renders prices yet | Week 2 (watchlist + LTP). The JSON API shows them now: `curl localhost:3000/dev/api \| jq .state.quotes` |

---

## 2. Is this needed if Claude can test?

Not for **correctness**. `npm run verify` — typecheck, lint, 109 unit tests,
offline, under ten seconds — plus the integration suite against the Neon `test`
branch are stronger and repeatable, and they remain the primary loop
(Appendix D §D.10). Claude runs those; you review the output.

It **is** needed for what only you can do: look at the rendered screen, judge
the UX, catch "it works but it's wrong." Before this, seeing the dashboard as
`broke@local` at 15:22 on a trading holiday meant restarting `next dev` with
three environment variables. Now it is one click.

And it gives both of you a **shared vocabulary**. `account-broke` means the
same world — ₹500, `broke@local`, 12:30 IST, RELIANCE at ₹1,257.50 — whether
you click "Test now", Claude curls `/dev/api`, or an integration test calls
`applyScenario('account-broke')`. When you say "it broke in `account-broke`",
Claude can reproduce it exactly.

## 3. How Claude uses it

Three ways, none of which need a browser:

```bash
# 1. The JSON API — same commands as the page's buttons
curl -s localhost:3000/dev/api | jq '.clock, .user'
curl -s -X POST localhost:3000/dev/api -H 'content-type: application/json' \
     -d '{"action":"apply-scenario","id":"market-holiday"}' | jq .clock

# 2. The state file — the truth; the page and the API are views of it
cat .dev-state.json

# 3. The scenario layer directly, in an integration test
await applyScenario('account-broke');
expect((await getCashBalance(userId))).toBe(50_000);
```

`tests/integration/dev-scenarios.test.ts` applies every ready scenario twice
and asserts the same world both times — the idempotency contract.

---

## 4. The page

```
┌─ WORLD ──────────────────────────────────── [clear state] [reset db] ─┐
│ Clock  15 Sep 2026, 12:30:00 IST  [Market open]  frozen                │
│  [pre-open][open][mid][15:18][15:22][closed][weekend][holiday][system] │
│  advance  [+1m] [+15m] [+1h] [next trading day]                        │
│ User   [ funded@local · Order placement, fund checks ▾ ]  [switch]     │
│ Data   [fixture]  prices from the table below, quoteTime = now − 15 min │
│ Cash   ₹5,00,000.00  [+₹1,00,000] [+₹500] [ ₹ ____ ] [deposit]         │
├─ NOW TESTING · active: account-funded ──────────────────────────────────┤
│  Empty account        Funded account ●      Broke account              │
│  ☐ cash shows ₹0.00   ☐ cash ₹5,00,000.00   ☐ cash shows ₹500.00       │
│  [Test now]           [Test again]          [Test now]                 │
├─ PRICES (fixture) ──────────────────────────────────────────────────────┤
│ RELIANCE  1,257.50  1,257.50  —   [−2%][−0.5%][+0.5%][+2%] [____][set] │
│ TCS       4,120.00  …                                                   │
├─ INSPECT · funded@local ────────────────────────────────────────────────┤
│ Cash ₹5,00,000  Net realised +₹0  Charges ₹0  Trades 0  MIS 0  CNC 0   │
│ ▾ Ledger (1)   ▸ Orders (0)   ▸ Trades (0)   ▸ Open positions (0)      │
├─ ALL SCENARIOS (Appendix D §D.9) ───────────────────────────────────────┤
│ Account state · 3/4 ready   Market state · 8/8 ready   Auth · 1/1 …    │
└─────────────────────────────────────────────────────────────────────────┘
```

### World

| Control | What it does |
|---|---|
| Clock presets | Freeze time at one of `TIME_PRESETS` (`lib/time/presets.ts`). **system** returns to the real clock. |
| advance | Move the frozen clock. If it was the system clock, this freezes it at now + Δ — you asked to move time, so time becomes yours. **next trading day** jumps to 09:15 IST on the next weekday (holidays are not skipped; the badge shows them). |
| User | Which seed account you are. **none** = no dev user: the real Auth.js login path, for testing the form itself. `holdings@local` already holds 50 RELIANCE + 10 TCS (CNC) and `intraday@local` 100 ITC (MIS) — placed by the seed through `placeMarketOrder` at the `midSession` instant, so the rows are exactly what a live buy leaves (`lib/db/seed-data.ts`). |
| Data | Which `QuoteProvider` is live: `fixture` (prices below) or `yahoo` (real, delayed). |
| Cash | Deposit into the current dev user through `lib/db/queries/funds.ts` — the same write path the Funds page will use, so a dev-tools deposit is indistinguishable from a real one. |
| clear state | Delete `.dev-state.json`. Back to whatever the env vars say (`npm run dev:market` still works). |
| reset db | Wipe every `is_seed_data = true` row and reseed. Asks first. Refuses if the database holds any non-seed user — see §7. |

### Now testing

Scenarios flagged `focus: true` in `lib/dev/scenarios.ts`. **Test now** applies
the scenario — user, clock, prices, any extra DB state — then lands you on its
route. The card lists what to look for; the DEV banner on every page names the
active scenario and links back here.

Flip `focus` as features land. That is the whole "what are we currently
testing" mechanism — deliberately a one-line edit, not a clever inference.

### Prices (fixture)

Every symbol the fixture provider knows. `±%` buttons move the LTP relative to
its current value, rounded to the ₹0.05 tick; the box sets it exactly.
**Prev close is left alone** when you move a price, so the change column (and
any % change in the app) reflects what you did. The provider reports
`quoteTime` as now − 15 minutes to mimic Yahoo's delay — the delayed badge
behaves exactly as it will in production.

**Data → switch to yahoo** replaces the fixture with the real `YahooProvider`
for this dev process: the watchlist then shows live delayed quotes with their
exchange timestamps, and `price_cache` fills exactly as it does in production
(60 s TTL while the market is live, 6 h otherwise). Switch back to `fixture`
to drive prices by hand again. The fixture table is ignored while `yahoo` is
selected. Note the frozen dev clock: with a fixed time set, "age" is computed
against that time, not the wall clock — use **system time** when reading ages.

### Inspect

What the backend has written for the current dev user: cash, realised P&L,
charges paid, and the last dozen ledger rows, orders, trades (with charge
breakdowns), and open positions. This is the **assert** step: arrange with a
scenario, act in the app, then come back here and read the rows — no database
tool needed. Once orders exist, this is where you check a charge breakdown
against your hand calculation.

---

## 5. The JSON API

`GET /dev/api` returns the same snapshot every command returns:

```json
{
  "state":     { "user": "funded@local", "fixedTime": "...", "provider": "fixture", "scenario": "...", "quotes": { ... } },
  "clock":     { "nowIST": "15 Sep 2026, 12:30:00 IST", "session": "NORMAL", "tradingDayIST": "2026-09-15", "fixed": true },
  "user":      { "email": "funded@local", "displayName": "Funded Account", "isSeed": true },
  "scenarios": [ { "id": "account-broke", "status": "ready", "focus": true, "route": "/dashboard", ... } ],
  "inspect":   { "summary": { "cashPaise": 50000000, ... }, "ledger": [ ... ], "orders": [ ... ], ... }
}
```

`POST /dev/api` with `{ "action": ..., ...args }`:

| action | args | notes |
|---|---|---|
| `apply-scenario` | `id` | returns `route` |
| `set-clock` | `time` — preset key or ISO with offset | |
| `use-system-clock` | | |
| `advance-clock` | `minutes` | |
| `next-trading-day` | | |
| `set-user` | `email` or `null` | |
| `set-provider` | `provider` | `fixture` or `yahoo` |
| `set-price` | `symbol`, `ltpPaise` | integer paise |
| `move-price` | `symbol`, `bps` | e.g. `200` = +2 % |
| `set-day-open` | `symbol`, `dayOpenPaise` | the session's opening price — what a queued order fills at |
| `fill-queued` | | runs the fill-queued-orders routine now (all users, dev clock, fixture prices); returns the summary as `filled` |
| `automate` | | runs the automation now (all users, dev clock, the fixture's synthetic bars): corporate actions, resting limits, stops / targets, the 15:20 square-off; returns the summary as `automation` (`limitsFilled`, `stopsHit`, `targetsHit`, `squaredOff`, `corporateApplied`, `waiting`, …). The same button is "run automation now" under World on `/dev`. The synthetic walk is deterministic — seeded by symbol and timeframe, ending at the fixture LTP — so the bar a scenario decides on is the same every time |
| `deposit` | `rupees`, optional `email` (defaults to the dev user) | returns `balanceAfter` |
| `reset-db` | | returns `seeded` report |
| `clear` | | |

Errors are `400 { "action": ..., "error": "..." }`. Outside development every
request is `404`.

```bash
# A complete arrange → act → assert from a shell
API=localhost:3000/dev/api
curl -s -X POST $API -H 'content-type: application/json' -d '{"action":"apply-scenario","id":"account-funded"}' >/dev/null
curl -s -X POST $API -H 'content-type: application/json' -d '{"action":"move-price","symbol":"RELIANCE","bps":-250}' | jq .state.quotes.RELIANCE
# ...act in the browser...
curl -s $API | jq '.inspect.summary, .inspect.trades[0].breakdown'
```

---

## 6. Adding a scenario (part of a feature's definition of done)

Open `lib/dev/scenarios.ts` and add an entry:

```ts
{
  id: 'order-market-buy-cnc',              // stable, kebab-case — it appears in URLs
  title: 'Market buy, CNC',
  feature: 'orders',
  week: 3,
  focus: true,                             // show under "Now testing"
  status: 'ready',                         // flip from 'not-built'
  description: 'funded@local · RELIANCE at ₹1,257.50 · buy 50',
  route: '/watchlist',
  setup: {
    user: 'funded@local',
    time: 'midSession',
    quotes: { RELIANCE: 125_750 },
    // Optional extra DB state. MUST be idempotent — applying twice leaves the
    // same world. Check before inserting.
    seed: async ({ userId, db }) => { /* ... */ },
  },
  expect: [
    'Charge preview: STT ₹63, exch ₹1.93, SEBI ₹0.06, stamp ₹9, GST ₹0.36 — total ₹74.35',
    'Thesis is required — submit is blocked without it',
  ],
}
```

`tests/unit/dev-scenarios.test.ts` validates the registry (unique ids, real
seed users, valid presets, absolute routes). `tests/integration/dev-scenarios.test.ts`
applies it twice against the test database. Run `npm run verify:full` before
committing.

Several §D.9 scenarios are already listed as `not-built` placeholders so the
catalogue is visible now; each becomes real by flipping its status when its
feature lands.

---

## 7. How it works, and the trade-offs

### One shared state, in a file

The three seams — the clock (`lib/time/index.ts`), the current user
(`lib/auth/session.ts`) and the quote provider (`lib/market/index.ts`) — were
process env vars read once at startup. In development they now consult
**`lib/dev/state.ts`** on every call: one process-wide state persisted to a
gitignored `.dev-state.json`, cached on `globalThis` with an mtime check.

Why a file and not cookies: zero call-site changes (`clock.now()` is still
`clock.now()`), it works identically for pages, Server Actions, Route Handlers
and curl, and it survives restarts. **The trade-off: the browser and a curl
session see the same world.** If Claude applies a scenario while you are
looking at a page, your next navigation reflects it. The DEV banner always
names the active scenario, so this is visible rather than surprising.

Why not module scope: the Next 16 docs are silent on whether server chunks
share a module graph in `next dev`, so nothing state-related lives in module
scope. This was verified empirically — state set through `/dev/api` is seen by
a different route handler (`/api/health`) and by a server-component render
(`/dashboard`), with no stale reads and no recompiles.

### Env vars are defaults, the file is the state

`npm run dev:market` sets `TV_FIXED_TIME` and `TV_DEV_USER`; with no state file
those are what you get. Once the file exists it is the whole state — which is
how you can switch the dev user **off** to test the real login form even while
the env var is set. "clear state" deletes the file.

### Why `reset db` sometimes refuses

Neon connection strings never contain the branch name, so the only reliable
sign that a database is somebody's real record is its data: any user with
`is_seed_data = false`. If you register an account by hand on your dev branch
(to test the form), reset will refuse until you delete that row. That is the
guard doing its job; the message says so.

### Safety

- `lib/dev/guards.ts` → `assertDevTools()` gates every command, the page and
  the API. It passes only when `NODE_ENV !== 'production'`. Vercel sets
  `NODE_ENV=production` for **both** production and preview deployments.
- `/dev` is excluded from `proxy.ts`'s matcher so the layout's own `notFound()`
  produces a real 404 rather than a redirect to `/login` that hints the route
  exists. Verified: `/dev`, `/dev/api`, `POST /dev/api {reset-db}` → 404 on a
  production build; no state file is created.
- `lib/env.ts` still refuses to boot with any `TV_*` variable in production.
- `next.config.ts` excludes `docs/`, `tests/`, `chat/` and friends from
  output-file tracing — without that, the dynamic `fs` path in `state.ts` made
  Next bundle the whole project (chat logs included) into every function.
