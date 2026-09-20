# TradeVector — Deployment, Neon & Vercel Operations

**Companion to Appendix C (cost audit). Verified 14 September 2026.**
Free-tier terms move. Re-check anything you are about to architect around.

This document covers four things:

1. [Setting up Neon](#1-neon-setup) — project, branches, connection strings
2. [Setting up Vercel](#2-vercel-setup) — import, env vars, first deploy
3. [The idle-database question](#4-the-idle-database-question) — and why the
   obvious answer is wrong
4. [Living inside 0.5 GB](#5-living-inside-05-gb) — what actually grows, with
   the arithmetic

Two corrections to Appendix C are recorded in [§7](#7-corrections-to-appendix-c).
Read those before you trust the 10-second number anywhere.

---

## 0. Before you start

| Need | Check |
|---|---|
| Node 22+ | `node -v` |
| GitHub CLI, authenticated | `gh auth status` |
| A GitHub account | for Neon and Vercel SSO |
| `pg_dump` / `psql` | `sudo dnf install postgresql` — needed for backups |

One Vercel Hobby constraint worth knowing before you create the repo: **Vercel
cannot connect a Hobby project to a repository owned by a GitHub organisation.**
Keep the repo under your personal account. (It can still be private.)

```bash
gh repo create tradevector --private --source=. --remote=origin
git add -A && git commit -m "chore: scaffold"
git push -u origin main
```

---

## 1. Neon setup

### 1.1 Create the project

1. Go to **[console.neon.tech](https://console.neon.tech)** → **Sign in with GitHub**.
2. **Create project**:

| Field | Value | Why |
|---|---|---|
| Name | `tradevector` | |
| Postgres version | 17 | latest stable |
| Region | **AWS ap-southeast-1 (Singapore)** | closest to India; ~40 ms vs ~230 ms for US-East |
| Plan | Free | |

> **Region matters more than anything else on this page.** Every page load makes
> at least one database round trip. Singapore costs you ~40 ms; the default
> US-East costs ~230 ms on every single query. You cannot change a project's
> region later without recreating it, so get it right now.

Neon creates a default branch called `production` (older projects: `main`).

### 1.2 Create the three branches

Appendix D §D.5 wants three databases that never mix. On Neon these are
branches — copy-on-write, created in under a second, free up to 10 per project.

| Branch | Role | Resettable |
|---|---|---|
| `production` | **your real trading record** | **never** |
| `dev` | local development | on demand (`npm run db:reset`) |
| `test` | automated integration tests | wiped before every run |

Neon gives you `production` on project creation. Create the other two.

#### From the console (simplest)

**Branches → Create new branch**, twice. Settings for both:

| Field | `dev` | `test` |
|---|---|---|
| Name | `dev` | `test` — **must contain "test"**, see below |
| **Auto-delete** | **Never** | **Never** |
| Parent branch | `production` | `production` |
| Data option | Branch data and schema | Branch data and schema |

> ⚠️ **The Auto-delete dropdown defaults to "After 1 day."** Leave it and Neon
> silently deletes the branch tomorrow, taking your local setup with it. Both of
> these are permanent branches — set it to **Never**. (Auto-delete *is* the right
> setting for the throwaway branches below.)

Why `test` must have "test" in its name: [`lib/db/index.ts`](../lib/db/index.ts)
refuses to connect when `NODE_ENV=test` and the URL does not contain the
substring. The test suite runs `TRUNCATE` between tests — that guard is what
stops it ever pointing at your real trades.

The data option does not matter today (`production` is empty), and
"Branch data and schema" is the non-beta choice.

#### Or from the CLI

```bash
npm i -g neonctl
neonctl auth                       # opens a browser

neonctl branches list --project-id <your-project-id>
neonctl branches create --name dev  --parent production
neonctl branches create --name test --parent production
```

**Throwaway branches are the point of using Neon.** Before letting Claude Code
run a risky migration:

```bash
neonctl branches create --name feat/bracket-orders --parent dev
# ... let it break things ...
neonctl branches delete feat/bracket-orders      # zero consequence
```

For these, "Auto-delete after 1 day" is exactly what you want — they should
clean themselves up.

### 1.3 Get the connection strings

Console → your project → **Connect**. For each branch, copy the **pooled**
string — the host containing `-pooler`:

```
postgresql://USER:PASS@ep-xxxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
                             ^^^^^^^ this matters
```

**Always use the pooled host.** Serverless functions open a connection per
invocation; the pooler (PgBouncer) multiplexes them so you do not exhaust the
connection limit. The app already sets `prepare: false`, which PgBouncer
requires.

Use the **direct** (non-pooled) host only for `pg_dump`, `psql`, and
`drizzle-kit push`.

### 1.4 Wire up locally

```bash
cp .env.example .env.local
```

Fill in two values:

```bash
DATABASE_URL="<the dev branch pooled string>"
AUTH_SECRET="<see below>"
```

Generate the secret — `npx auth secret` prints a value but does **not**
reliably write it into `.env.local`, so do it yourself:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Then create the schema and seed:

```bash
npx drizzle-kit push --force   # creates all 19 tables from lib/db/schema.ts
npm run db:seed                # instruments, 2026 holidays, four fixture users
npm run dev
```

`--force` skips drizzle-kit's interactive "apply these changes?" prompt. Safe on
an empty `dev` branch; **do not** use it against `production` — §2.4 covers the
reviewed path for that.

Open <http://localhost:3000>. You should land on `/login`. Every seed user's
password is `tradevector-dev-password` — try `funded@local`, which starts with
₹5,00,000.

To skip the login screen entirely while developing:

```bash
TV_DEV_USER=dev-trader@local npm run dev
```

> **How `.env.local` reaches the scripts.** `next dev` loads `.env` files
> itself, but standalone scripts run through tsx (the seed script, the job
> scripts) do not — and plain `dotenv/config` only reads `.env`, never
> `.env.local`. So [`lib/env.ts`](../lib/env.ts) loads both explicitly, at the
> top of the one module everything else reads `process.env` through.
>
> It has to live there rather than in each script: ESM evaluates imported
> modules *before* the importing file's own statements, so a `loadDotenv()` call
> in a script body runs after `lib/env.ts` has already tried to read
> `DATABASE_URL` and thrown. `drizzle.config.ts` keeps its own copy because it
> does not import `lib/env.ts`.

### 1.5 Wire up the test branch

Unit tests need no database and always run. Integration tests
([`tests/integration/`](../tests/integration/)) skip themselves unless
`TEST_DATABASE_URL` is set, which is what keeps CI offline and `npm run verify`
under ten seconds.

#### First: give the test branch a database whose name says "test"

[`lib/db/index.ts`](../lib/db/index.ts) refuses to run the suite against a URL
that does not contain the substring `test`. **Neon connection strings never
contain the branch name** — they carry an auto-generated endpoint ID
(`ep-xxxxx-xxxxx-...`) and, by default, the database `neondb`. So the `test`
branch's default URL cannot satisfy the guard:

```
postgresql://...@ep-xxxxx-xxxxx-pooler.<region>.aws.neon.tech/neondb
                 ^ endpoint id, not the branch name      database ^ no "test"
```

The database name is the one part you control, so create one named for the job.
In the Neon console: **Branches → `test` → Databases → New Database**, named
`tradevector_test`. Or over SQL, against the **direct** (non-pooled) host:

```sql
CREATE DATABASE tradevector_test;
```

> `CREATE DATABASE` cannot run through the `-pooler` host — PgBouncer will not
> allow it inside a pooled transaction. Drop `-pooler` from the hostname for
> this one statement.

Now the URL ends `/tradevector_test`, the guard is satisfied, and it is
satisfied *meaningfully* — the connection string literally names itself as the
test database rather than passing on a coincidence.

#### Then wire it up

Add it to `.env.local` (pooled host, `tradevector_test` database):

```bash
TEST_DATABASE_URL="postgresql://...-pooler...aws.neon.tech/tradevector_test?sslmode=require"
```

Push the schema to it once. The `VAR=value command` prefix sets the variable for
that single command only — it does not change `.env.local`, which still points
`DATABASE_URL` at `dev`:

```bash
TEST_URL=$(grep -oP '(?<=^TEST_DATABASE_URL=")[^"]+' .env.local)
DATABASE_URL="$TEST_URL" npx drizzle-kit push --force
```

Then:

```bash
npm test        # 85 tests — integration included
```

The suite truncates every table between tests, so the `test` database holds
nothing you care about by design. Confirm the guard genuinely protects you by
pointing it somewhere it should refuse:

```bash
DEV_URL=$(grep -oP '(?<=^DATABASE_URL=")[^"]+' .env.local)
TEST_DATABASE_URL="$DEV_URL" npx vitest run tests/integration
# → FATAL: test run pointed at a database whose URL does not contain "test"
```

If you ever see that message unexpectedly, fix the URL — do not weaken the
check. It is the only thing standing between a `TRUNCATE` and your trade record.

> **How the suite finds `TEST_DATABASE_URL`.** `lib/env.ts` deliberately skips
> .env loading under Vitest, so the guard-rail tests stay hermetic — otherwise a
> real `AUTH_SECRET` from `.env.local` would leak in and the "refuses to boot
> without a secret" tests would pass in CI and fail on your machine.
> [`tests/setup.ts`](../tests/setup.ts) therefore reads `.env.local` itself and
> takes **only** `TEST_DATABASE_URL` from it.

CI does not need any of this. [`ci.yml`](../.github/workflows/ci.yml) runs
typecheck, lint, unit tests and the production build with no database and no
secrets — integration tests skip there, as intended.

### 1.6 Reduce the restore window

Neon counts each branch's **history** (the point-in-time restore window) toward
your 0.5 GB. On the Free plan, set it to the minimum your project offers:

Console → **Settings** → **Storage** → restore window.

You take `pg_dump` backups (§6) anyway, so a long restore window buys you very
little and costs you storage you do not have.

---

## 2. Vercel setup

### 2.1 Import the project

1. **[vercel.com](https://vercel.com)** → **Sign in with GitHub** → **Add New → Project**
2. Import `tradevector`. Framework auto-detects as Next.js — change nothing.
3. **Do not deploy yet.** Add the environment variables (§2.2) first.

If you do deploy first, the build fails with:

```
Error: FATAL: invalid environment.
  DATABASE_URL: DATABASE_URL is required
```

That is [`lib/env.ts`](../lib/env.ts) working. It throws at module evaluation,
which Next.js hits while collecting page data — so a missing variable fails the
*build* rather than producing a deployment that 500s on first request. Add the
variables and redeploy; nothing is broken.

### 2.2 Function region — must match Neon ⚠

**Vercel Functions default to `iad1` (Washington, D.C.) for every new project.**
Your Neon project is in Singapore. Left alone, every database query would cross
the Pacific — roughly 230 ms instead of ~40 ms, on every query, throwing away the
region decision §1.1 made you care about.

[`vercel.json`](../vercel.json) in the repo root pins it:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "regions": ["sin1"]
}
```

`sin1` is `ap-southeast-1`, Singapore — the same region as the Neon project.
Hobby allows a single region, which is all this needs.

> **Why the database's region and not yours?** A page render makes several
> database round trips but only one round trip back to you. Functions in Mumbai
> (`bom1`) with the database in Singapore would pay ~40 ms × every query;
> functions beside the database pay it once, on the response. Static assets are
> served from whichever of Vercel's ~126 PoPs is nearest you regardless, so
> nothing about this slows down page loads.

Confirm it took effect after deploying: the deployment summary shows the
function region, and `/api/health` reports `latencyMs` — expect double digits
warm, not ~250.

### 2.3 Environment variables

Settings → **Environment Variables**. Vercel scopes each variable to
Production / Preview / Development — use that, it is what keeps your real
trading record away from your experiments.

| Variable | Production | Preview | Value |
|---|---|---|---|
| `DATABASE_URL` | ✅ | — | `production` branch **pooled** string |
| `DATABASE_URL` | — | ✅ | **`dev` branch** pooled string |
| `AUTH_SECRET` | ✅ | ✅ | a different random value per scope |

Generate each secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

> **Never point a Preview deployment at the `production` branch.** A preview is
> code you have not reviewed yet, running against irreplaceable data.

**Do not set `TV_DEV_USER`, `TV_FIXED_TIME`, `TV_PROVIDER`, or `TV_SCALE` on
Vercel — ever.** `lib/env.ts` throws on boot if it sees them in production, so
the deploy will fail loudly rather than silently serving a bypassed login. That
is deliberate. If a build fails with `FATAL: TV_DEV_USER is set in production`,
the guard just saved you.

### 2.4 Deploy

```bash
npm i -g vercel
vercel login
vercel          # preview deploy
vercel --prod   # production
```

### 2.5 Migrate the production branch

`drizzle-kit push` is fine for `dev`. For production, generate SQL and review it
before it runs:

```bash
npm run db:generate                              # writes drizzle/*.sql — read it
DATABASE_URL="<production DIRECT string>" npx drizzle-kit migrate
```

Take a snapshot first (§6). Every time.

### 2.6 Verify

```bash
curl -s https://tradevector.vercel.app/api/health | jq
```

```json
{
  "status": "ok",
  "db": "reachable",
  "latencyMs": 812,
  "environment": "production",
  "market": { "session": "NORMAL", "tradingDayIST": "2026-09-14" },
  "seedData": { "users": 0, "trades": 0, "leaked": false }
}
```

Three things to check: `status` is `ok`, `environment` is `production`, and
`seedData.leaked` is `false`. That last one is the Appendix D §D.11 assertion —
if it is ever `true`, test data has reached your real record and the endpoint
starts returning 503 until you clean it.

A first-call `latencyMs` near 800 is the Neon cold start, which is the subject
of the next section.

---

## 3. GitHub Actions

The workflows in `.github/workflows/`:

| Workflow | Schedule | Purpose |
|---|---|---|
| `ci.yml` | every push + PR | `npm run verify`, `npm run audit`, production build |
| `keepalive.yml` | 09:05 IST, Mon–Fri | wake the Neon compute before you trade (§4) |
| `fill-queued-orders.yml` | 09:35 and 10:35 IST, Mon–Fri | fill the market orders queued outside market hours at the session's opening price, once the delayed feed shows it (`lib/trading/queue-order.ts`). Idempotent; no-op on holidays and when nothing is queued. Missed it? `gh workflow run fill-queued-orders.yml`, or open any page during the session (`<CheckOnLoad>` runs it for you; "Check now" on Orders runs it by hand) |
| `automation.yml` | 11:35, 13:35, 15:40, 16:10 IST, Mon–Fri | the resting things, decided on the day's bars (`lib/trading/automation.ts`): corporate actions for held scrips (recorded from the feed, applied on the ex-date), resting limit orders, stops and targets on open positions, and — after 15:30 — the 15:20 square-off of MIS positions with the ₹50 + GST penalty. The two in-session runs keep the pages current for anyone not looking; 15:40 settles the day; 16:10 retries a late feed. A fill is dated by its **bar**, never by when the job ran. Idempotent; no-op on holidays. Missed it? `gh workflow run automation.yml`; during the session every page load runs it for the trader looking |
| `housekeeping.yml` | 08:00 IST Sunday | sync `market_holidays` from `lib/market/holidays-2026.ts`, storage report, prune stale quotes (§5) |
| `sync-instruments.yml` | 07:30 IST Sunday | NSE + BSE equity lists → `instruments` (upsert; delistings marked inactive, never deleted) |
| `rates-watch.yml` | 09:00 IST Monday | read Zerodha's public charges page, calculator script and the holiday calendar; **fail** (you get an email) if any figure differs from our defaults. Changes nothing — see `docs/legal.md` |

Add the one secret they need:

```bash
gh secret set DATABASE_URL --body "<production branch pooled string>"
```

Test them without waiting for the schedule:

```bash
gh workflow run keepalive.yml
gh workflow run fill-queued-orders.yml
gh workflow run automation.yml
gh workflow run housekeeping.yml
gh workflow run rates-watch.yml
gh workflow run sync-instruments.yml
gh run watch
```

**Two Actions gotchas that will silently break your cron** (Appendix C §C.5):

1. **Scheduled workflows are disabled after 60 days of repository inactivity.**
   The weekly `housekeeping.yml` run does not count as activity — commits do.
   `housekeeping.yml` exists partly so you notice this in a log rather than
   discovering it months later.
2. **`schedule` is best-effort.** Delays of 10–30 minutes are normal under peak
   load. Fine for a warm-up. Fatal for anything that must act at a specific
   market time — which is why the auto square-off squares off **at the price
   of the 15:20 candle looked up from history**, never at whatever price
   exists when the job happens to run (`lib/trading/triggers.ts`). Decouple
   *when the job runs* from *what price it uses*.

   **Measured on this repo, 14–17 Sep 2026:** the 09:05 IST keepalive cron
   fired at 14:41, 14:24 and 14:17 IST — five hours late, three days running
   — and the 09:35 fill cron had not fired by 09:42 on the 17th (two queued
   orders sat unfilled until "Fill now"). So the schedule is a backstop, not
   the mechanism: what actually fills your queued orders and enforces your
   stops during the session is `<CheckOnLoad>` in the app layout — every page
   you open runs the same routines for your account (throttled to once per
   45 s). If you need minute-precise runs without opening the app, trigger
   the workflow by `workflow_dispatch` from an external scheduler
   (`POST /repos/{owner}/{repo}/actions/workflows/automation.yml/dispatches`
   from cron-job.org with a fine-grained token, `actions: write`); dispatched
   runs start within seconds. The job stays in Actions either way.

---

## 4. The idle-database question

You asked how to stop the database going idle. The honest answer is that **you
should not try**, and on the Free plan you could not even if you wanted to.

### 4.1 Why you cannot

| Free-plan fact | Consequence |
|---|---|
| Scale-to-zero after 5 min idle | **Cannot be disabled** on Free |
| 100 CU-hours per project per month | The hard budget |
| Smallest compute size is 0.25 CU | The cheapest possible always-on option |

Run the smallest compute around the clock:

```
0.25 CU × 730 hours = 182.5 CU-hours/month
```

That is **1.8× the entire monthly allowance.** You would exhaust it around day
16, and then — per Neon's own terms — *the compute suspends until the next
billing period.* Your app would be down for two weeks a month.

A 5-minute keepalive ping is the same trap with extra steps: it keeps the
compute awake continuously, so it costs the same 182 CU-hours and produces the
same outage. **The naive fix causes the failure it was meant to prevent.**

### 4.2 Why you do not need to

Scale-to-zero is not a bug you work around. It is the mechanism that makes the
free tier sustainable, and its actual cost is one cold start:

```
Cold start (compute resuming from zero)  ~500–900 ms
Warm query (Singapore region)            ~40–60 ms
```

You pay that once, on the first request after five idle minutes. Then it is warm
for as long as you keep using it. During an actual trading session you are
issuing requests constantly, so you never see it again.

Measure yours rather than trusting mine — the keepalive job reports it:

```bash
gh workflow run keepalive.yml && gh run watch
# [keepalive] compute responded in 687 ms
```

### 4.3 What the app actually does about it

Four decisions already in the code, in descending order of effect:

**1. Zero database queries to render a page for a logged-in user.**
Auth.js uses JWT sessions (`lib/auth/config.ts`), so the session lives in a
signed cookie. There is no session row to look up. Page navigation costs no
database wake-up at all.

**2. The holiday set is cached in module scope for an hour.**
`lib/market/index.ts` reads `market_holidays` once per warm instance rather than
once per request. The list changes annually; reading it every request would wake
the compute for nothing.

**3. Analytics read one precomputed row.**
`analytics_cache` holds the whole dashboard payload as JSON, written by a nightly
job (Appendix C §C.4 Fix B). The dashboard does a single-row primary-key lookup
instead of aggregating across `trades`.

**4. One deliberate wake-up per trading day, timed to you.**
`keepalive.yml` runs at 09:05 IST on weekdays — ten minutes before the market
opens — and does exactly one `SELECT 1`. It skips weekends and seeded holidays,
because waking the compute on Diwali spends budget to warm a database nobody is
about to query.

### 4.4 The budget, with numbers

| Activity | CU-hours/month |
|---|---|
| Active trading: 3 hrs/day × 22 trading days, 0.25 CU | 16.5 |
| Pre-market keepalive: 22 wake-ups, ~5 min warm each | 0.5 |
| Weekly housekeeping: 4 runs | 0.1 |
| Evening review / journaling: 1 hr/day × 30 | 7.5 |
| **Total** | **~25** |
| **Allowance** | **100** |

You have roughly 4× headroom. The thing that would actually blow this budget is
a polling loop left running overnight — a `setInterval` fetching quotes, or a
TanStack Query `refetchInterval` on a tab you forgot to close. The live-price
ticks (`components/auto-refresh.tsx`, Settings → Live prices) **stop when the
market is closed and when the tab is hidden** — `MarketClock.isLive()` on the
server and the Page Visibility API in the browser — so the "active trading"
line above already contains them: a tab left open during the session keeps the
compute awake, which it would be anyway.

The budget the ticks do touch is Vercel's: one function invocation per tick
(the RSC re-render) plus one every 45 s for the bookkeeping check. At the 5 s
floor that is ~4,500 + 500 a day, ~110k a month for one tab open every session
— a tenth of the Hobby plan's 1M. At the 15 s default, a third of that. Yahoo
sees at most one call per scrip on screen per 5 s (`CACHE_TTL_OPEN_MS`), shared
by every tab and user through `price_cache`; a 429 leaves the stale row in
place and the badge turns DELAYED as its age passes 2 minutes.

---

## 5. Living inside 0.5 GB

### 5.1 The failure mode

Exceeding the cap does not bill you and does not delete anything. **Writes start
failing.** Reads keep working. So the symptom is that you cannot log a trade,
which you would discover at the worst possible moment.

That is why `housekeeping.yml` reports usage weekly and shouts above 70%.

### 5.2 What your actual data costs

Measured against the schema in `lib/db/schema.ts`, one **completed round-trip
trade** writes:

| Rows written | Approx. bytes with indexes |
|---|---|
| 2 × `orders` (entry + exit) | 500 |
| 2 × `trades` | 500 |
| 2 × `charge_breakdowns` | 240 |
| 1 × `positions` | 300 |
| 1 × `journal_entries` (thesis text) | 400 |
| ~4 × `ledger_entries` | 800 |
| **Total per trade** | **≈ 3 KB** |

So:

| Trading volume | Per year | Years to fill 0.5 GB |
|---|---|---|
| 20 trades/month | ~720 KB | **~700** |
| 100 trades/month | ~3.6 MB | ~140 |
| 10 trades/day | ~7.5 MB | ~68 |

**Your trade history is not the constraint and never will be.** Appendix C said
"hundreds of thousands of trades" and that holds: the cap is ~170,000 completed
trades.

Fixed overheads, also negligible:

| Table | Rows | Size |
|---|---|---|
| `instruments` (full NSE + BSE master) | ~7,000 | ~3 MB |
| `price_cache` (one row per instrument) | ~7,000 | ~1 MB |
| `market_holidays` | ~17/year | ~2 KB |
| `daily_snapshots` | ~250/year/user | ~40 KB/yr |
| `analytics_cache` | 1/user | ~20 KB |

Total steady state: **under 10 MB**, or about 2% of the cap.

### 5.3 The one thing that will actually eat the cap

Persisted 1-minute candles.

Appendix C §C.8 recommends storing candles you have already fetched, so your
historical record survives Yahoo disappearing. That advice is correct. It is also
the only part of this schema with genuinely dangerous growth:

```
One instrument, one trading day = 375 one-minute candles (09:15–15:30)
375 candles × ~100 bytes with index = ~37 KB per instrument per day
```

| Candle retention policy | Storage per year |
|---|---|
| 50 instruments, every trading day | **~460 MB — blows the cap in one year** |
| 10 instruments, every trading day | ~92 MB |
| Only instruments you actually traded (~20/month), 5 days around each trade | ~11 MB |

**So when you build the `candles` table in month 2, scope it deliberately:**

1. Store candles **only for instruments you have an order in** — not for
   everything you glanced at.
2. Store a **window around the trade** (entry day ± 2 days), not the full
   history.
3. Give the table a retention policy from day one and enforce it in
   `housekeeping.ts`. A candle from eight months ago that reconstructed a fill
   you already recorded is dead weight — the `trades` row is the record you
   care about.

Do not let this one turn into "we'll clean it up later." Later is when writes
start failing.

### 5.4 Check it yourself

```bash
npm run job:housekeeping
```

```
[housekeeping] table sizes:
[housekeeping]   instruments            2856 kB
[housekeeping]   price_cache            1024 kB
[housekeeping]   trades                 96 kB
[housekeeping]   ...
[housekeeping] database total: 8912 kB — 1.7% of the 0.5 GB Free cap
```

Or directly:

```sql
SELECT c.relname,
       pg_size_pretty(pg_total_relation_size(c.oid)) AS size
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY pg_total_relation_size(c.oid) DESC;
```

### 5.5 If you do approach the cap

In order of what to do first:

1. **`neonctl branches list`** — delete branches you forgot about. Each one
   holds its own diverged data.
2. **Shorten the restore window** (§1.6). Branch history counts toward storage.
3. **Prune candles** per §5.3.
4. **Prune `price_cache`** — `housekeeping.ts` already drops rows older than 30
   days; lower the TTL if needed.
5. **Archive, never delete, trades.** `pg_dump` the old rows, verify the dump
   restores, then and only then remove them. The trade record is the entire
   point of the project.

---

## 6. Backups

The trade record is irreplaceable and Neon's free tier gives you one manual
snapshot. So take your own.

```bash
npm run db:snapshot -- production   # → .snapshots/tradevector-production-<timestamp>.sql.gz
npm run db:snapshot                 # whatever DATABASE_URL points at (.env.local = the dev branch)
```

The branch form is the one that matters. It asks `neonctl` for that branch's
connection string and hands it straight to `pg_dump`, so the production URL
never appears on a command line, in shell history, or in `.env.local`. The
bare form dumps your **dev** branch — useful before a migration you are about
to try locally, but it is not a backup of your trades.

**Run it:**

- before every schema migration, without exception
- on any day you logged trades you could not reconstruct
- monthly as a habit

`.snapshots/` is gitignored — a dump contains password hashes and your full
trading history, and does not belong in a repo. Copy it somewhere off this
machine.

Restore:

```bash
gunzip -c .snapshots/tradevector-production-20261014T183000Z.sql.gz | psql "$(neonctl connection-string production)"
```

**Test a restore at least once, into a throwaway branch**, before you need it.
An untested backup is a hope, not a backup.

```bash
neonctl branches create --name restore-test --parent production
gunzip -c .snapshots/tradevector-production-<timestamp>.sql.gz | psql "$(neonctl connection-string restore-test)"
neonctl branches delete restore-test
```

---

## 7. Corrections to Appendix C

Two things in Appendix C no longer match what the providers document. Both were
checked against Vercel's and Neon's own docs on 14 September 2026.

### 7.1 The 10-second function timeout is out of date ⚠

Appendix C §C.4 is built on "Serverless functions time out after 10 seconds on
Hobby," and `CLAUDE.md` records it as a platform constraint.

**Vercel now documents 300 s as both the default and the maximum for Hobby**
when Fluid compute is enabled — and Fluid compute is **on by default for new
projects**. The 10 s figure applies only to projects deployed before 23 April
2025 that are not using it. Hobby memory is also now 2 GB / 1 vCPU.

**What this changes:** nothing about the architecture, but the *reason* for it.
Running jobs in GitHub Actions is still the right call, on its own merits:

- the job code is version-controlled alongside the schema it depends on
- `npm run job:keepalive` runs identically on your laptop and in CI
- `workflow_dispatch` is a manual "run now" button
- logs are retained in the Actions tab
- it consumes zero Vercel function invocations

**What this changes practically:** the 10 s ceiling is no longer a reason to
avoid doing modest work in a Server Action. A charge preview, an order
placement, a CSV export can all take a couple of seconds without fear. Verify
Fluid compute is on for your project (Settings → Functions) and **confirm the
current limit yourself before relying on a long-running route** — this is the
number most likely to have moved again by the time you read it.

### 7.2 Neon's free tier has a compute budget, not just storage

Appendix C lists Neon Free as "0.5 GB storage, scale-to-zero compute" and rates
the risk **Low** because the data is tiny. The storage half is right. But the
plan also caps **compute at 100 CU-hours/project/month**, which Appendix C does
not mention — and that is the limit an always-on keepalive would hit, not
storage. See §4.1.

Neon's Free plan as documented on 14 September 2026:

| | |
|---|---|
| Storage | 0.5 GB/project — **writes fail** above it |
| Compute | 100 CU-hours/project/month, then compute suspends until next period |
| Scale-to-zero | after 5 min, **cannot be disabled** |
| Branches | 10/project |
| Projects | 100 |
| Network transfer | 5 GB/month/project |

---

## 8. Checklists

### First deploy

- [ ] Neon project in **ap-southeast-1**
- [ ] `dev` and `test` branches created
- [ ] `tradevector_test` database created on the `test` branch (§1.5) — the branch name alone does **not** satisfy the guard
- [ ] Both branches set to **Auto-delete: Never**
- [ ] Restore window set to the minimum
- [ ] `.env.local` filled with `DATABASE_URL` (dev, pooled) + `AUTH_SECRET`
- [ ] `npx drizzle-kit push --force` and `npm run db:seed` succeed
- [ ] `npm run dev` → can log in as `funded@local` and see ₹5,00,000
- [ ] `npm run verify` green
- [ ] GitHub repo private, under your **personal** account
- [ ] `vercel.json` pins `regions: ["sin1"]` to match the Neon region
- [ ] `gh secret set DATABASE_URL`
- [ ] Vercel: `DATABASE_URL` on Production = `production` branch; on Preview = `dev` branch
- [ ] Vercel: `AUTH_SECRET` set, different per scope
- [ ] Vercel: **no** `TV_*` variables anywhere
- [ ] `vercel --prod` succeeds
- [ ] `/api/health` returns `"status":"ok"`, `"environment":"production"`, `"leaked":false`
- [ ] `gh workflow run keepalive.yml` succeeds
- [x] `npm run db:snapshot -- production` has produced one file (first: 16 Sep 2026, 20 tables, 1 user, 0 seed rows)

### Monthly

- [ ] Neon console → usage: storage and CU-hours both comfortable
- [ ] Actions tab: keepalive and housekeeping still running (not disabled for inactivity)
- [ ] `npm run db:snapshot -- production`, copied off this machine
- [ ] `/api/health` → `leaked: false`

### Every January

- [ ] Re-seed `market_holidays` from NSE's new list
      (`lib/market/holidays-2026.ts` → add the next year's file)

---

## 9. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Build fails: `FATAL: TV_DEV_USER is set in production` | A dev seam reached Vercel | Delete it from Vercel env vars. The guard worked. |
| Build fails: `FATAL: AUTH_SECRET is required in production` | Missing secret | Generate one (§2.3) and add it to Vercel |
| Build fails: `FATAL: invalid environment. DATABASE_URL: DATABASE_URL is required` | Deployed before adding env vars | Add them (§2.3) and redeploy. The guard fails the build instead of shipping an app that 500s. |
| Every request slow (~250 ms+) even when warm | Functions in `iad1`, database in Singapore | `vercel.json` must pin `regions: ["sin1"]` (§2.2) |
| `FATAL: test run pointed at a database whose URL does not contain "test"` | Either `TEST_DATABASE_URL` points at `dev`/`production`, or it points at the `test` branch's default `neondb` database — Neon URLs never contain the branch name | Create a `tradevector_test` database on the `test` branch and point at that (§1.5). Do not weaken the check. |
| Integration tests skip even though `TEST_DATABASE_URL` is in `.env.local` | `lib/env.ts` skips .env loading under Vitest by design | `tests/setup.ts` reads it directly — confirm the line is present there (§1.5) |
| `DATABASE_URL is required` from a script, but `.env.local` has it | Something read `process.env` before the loader ran | `.env.local` is loaded by `lib/env.ts` (§1.4). A new standalone script must import from `@/lib/env` — or, if it does not, load dotenv itself the way `drizzle.config.ts` does. |
| `Interactive prompts require a TTY terminal` from drizzle-kit | `push` wants confirmation, shell is non-interactive | Add `--force` (safe on `dev`/`test`, never on `production`) |
| `npx auth secret` ran but `AUTH_SECRET` is still empty | It prints the value; it does not always write the file | Generate it yourself (§1.4) and paste it in |
| First request takes ~800 ms, then fast | Neon cold start | Expected. See §4.2. |
| `prepared statement "s1" already exists` | Connected via the pooler without `prepare: false` | Already set in `lib/db/index.ts` — check you have not overridden it |
| `too many connections` | Using the direct host from serverless | Use the `-pooler` host |
| Writes fail, reads work | 0.5 GB storage cap reached | §5.5 |
| Database unreachable mid-month | 100 CU-hours exhausted | Find the polling loop. See §4.4. |
| Scheduled workflows stopped | 60 days of repo inactivity | Commit something; re-enable in the Actions tab |
| `/api/health` → `leaked: true` | Seed data in production | `DELETE FROM users WHERE is_seed_data = true;` then find how it got there |

---

*Supersedes Appendix C §C.2 and §C.4 where they conflict, per §7.*
