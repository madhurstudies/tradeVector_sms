# TradeVector — Appendix D: Testing & Development Environment

**Addendum to the Project Charter v0.1**
Read before Phase 0. These decisions are cheap now and expensive later.

---

## D.1 The three seams

Your three problems —

> *"I can't log in every time"*
> *"I don't want to corrupt my real funds and trade history"*
> *"I can't test market-hours features at midnight"*

— are all the same problem: **your code reaches out and grabs the real world directly.** `new Date()` grabs the real clock. `fetch(yahoo)` grabs the real market. `getSession()` grabs your real account. None of those can be swapped, so testing means using the real thing.

The fix is three **seams** — interfaces where the real implementation can be replaced by a fake one.

| Seam | Real | Fake | Solves |
|---|---|---|---|
| **Clock** | System time | Frozen / scripted time | Midnight testing |
| **QuoteProvider** | Yahoo | Fixtures / replay | Deterministic prices, offline dev |
| **Identity** | Auth.js session | Seeded dev user | No login loop, no data contamination |

Build these three in Phase 0. Everything in this appendix follows from them.

---

## D.2 Seam 1 — The Clock

### The rule

> **`new Date()` and `Date.now()` appear exactly once in the codebase: inside `SystemClock`. Nowhere else. Ever.**

Add an ESLint rule to enforce it. This is the single highest-value constraint in the project.

### Implementation

```typescript
// lib/time/clock.ts

export interface Clock {
  now(): Date;
}

export class SystemClock implements Clock {
  now() { return new Date(); }
}

export class FixedClock implements Clock {
  constructor(private fixed: Date) {}
  now() { return this.fixed; }
  set(d: Date) { this.fixed = d; }
  advance(ms: number) { this.fixed = new Date(this.fixed.getTime() + ms); }
}

/** Runs at a multiple of real time from a chosen start. */
export class ScaledClock implements Clock {
  private realStart = Date.now();
  constructor(private virtualStart: Date, private scale = 1) {}
  now() {
    const elapsed = (Date.now() - this.realStart) * this.scale;
    return new Date(this.virtualStart.getTime() + elapsed);
  }
}
```

### Wiring it up

```typescript
// lib/time/index.ts
import { SystemClock, FixedClock } from './clock';

function build(): Clock {
  const frozen = process.env.TV_FIXED_TIME;
  if (frozen) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('TV_FIXED_TIME is forbidden in production');
    }
    return new FixedClock(new Date(frozen));
  }
  return new SystemClock();
}

export const clock: Clock = build();
```

Now at midnight:

```bash
TV_FIXED_TIME="2026-09-15T10:32:00+05:30" npm run dev
```

The app believes it's Tuesday mid-session. Market is open, orders fill, auto-square-off is 2h48m away. Everything works.

### MarketClock — the layer above

```typescript
// lib/market/market-clock.ts

export type Session =
  | 'CLOSED' | 'PRE_OPEN' | 'NORMAL'
  | 'SQUAREOFF_WINDOW' | 'HOLIDAY';

export class MarketClock {
  constructor(
    private clock: Clock,
    private holidays: Set<string>,   // 'YYYY-MM-DD' in IST
  ) {}

  nowIST(): Date { /* convert this.clock.now() to IST */ }

  session(): Session {
    const t = this.nowIST();
    if (this.isHoliday(t) || this.isWeekend(t)) return 'HOLIDAY';
    const mins = t.getHours() * 60 + t.getMinutes();
    if (mins >= 540 && mins < 555)  return 'PRE_OPEN';          // 09:00–09:15
    if (mins >= 555 && mins < 920)  return 'NORMAL';            // 09:15–15:20
    if (mins >= 920 && mins < 930)  return 'SQUAREOFF_WINDOW';  // 15:20–15:30
    return 'CLOSED';
  }

  isOpen() { return this.session() === 'NORMAL'; }
  tradingDayIST(): string { /* 'YYYY-MM-DD' */ }
}
```

**Every market-hours decision in the app asks `MarketClock`, never a raw timestamp.** Order acceptance, square-off, session badges, "market closed" messaging — all one dependency.

### Preset scenarios

```typescript
// lib/time/presets.ts — dev only
export const TIME_PRESETS = {
  preOpen:        '2026-09-15T09:05:00+05:30',
  justOpened:     '2026-09-15T09:16:00+05:30',
  midSession:     '2026-09-15T12:30:00+05:30',
  beforeSquareoff:'2026-09-15T15:18:00+05:30',
  duringSquareoff:'2026-09-15T15:22:00+05:30',
  afterClose:     '2026-09-15T17:00:00+05:30',
  weekend:        '2026-09-19T11:00:00+05:30',
  holiday:        '2026-10-20T11:00:00+05:30',  // seed as a holiday
} as const;
```

---

## D.3 Seam 2 — Market data

You already have the interface from Appendix C. Now give it three implementations.

```typescript
// lib/market/provider.ts
export interface QuoteProvider {
  getQuote(symbol: string): Promise<Quote>;
  getQuotes(symbols: string[]): Promise<Quote[]>;
  getCandles(symbol: string, from: Date, to: Date): Promise<Candle[]>;
}
```

| Implementation | Used in | Behaviour |
|---|---|---|
| `YahooProvider` | Production | Real network calls |
| `FixtureProvider` | Unit + integration tests | Reads canned JSON. Deterministic. No network. |
| `ReplayProvider` | Local dev | Replays a recorded trading day against the Clock |

### FixtureProvider — for tests

```typescript
// lib/market/fixture-provider.ts
export class FixtureProvider implements QuoteProvider {
  constructor(private data: Record<string, Quote>) {}
  async getQuote(symbol: string) {
    const q = this.data[symbol];
    if (!q) throw new Error(`No fixture for ${symbol}`);
    return q;
  }
  setPrice(symbol: string, paise: number) {
    this.data[symbol] = { ...this.data[symbol], ltpPaise: paise };
  }
}
```

Now a test reads like a sentence:

```typescript
it('triggers stop loss when price breaches', async () => {
  quotes.setPrice('RELIANCE', 125_750_0);   // ₹1,257.50
  const order = await placeBracket({ sl: 123_000_0, target: 131_000_0 });

  quotes.setPrice('RELIANCE', 122_500_0);   // breach
  clock.advance(60_000);
  await runOrderEngine();

  const pos = await getPosition(order.positionId);
  expect(pos.exitReason).toBe('SL_HIT');
  expect(pos.avgExitPaise).toBe(123_000_0);
});
```

No network. No market hours. Runs in milliseconds. **This is what Claude Code needs to verify its own work.**

### ReplayProvider — the killer feature for intraday dev

Record one real trading day of 1-minute candles for ~25 symbols. That's a few MB of JSON, committed to the repo. Then:

```typescript
export class ReplayProvider implements QuoteProvider {
  constructor(private clock: Clock, private day: RecordedDay) {}

  async getQuote(symbol: string) {
    const t = this.clock.now();
    const candle = this.day.candleAt(symbol, t);  // candle covering t
    return { symbol, ltpPaise: candle.close, quoteTime: candle.time };
  }
}
```

Pair it with `ScaledClock` at 60x and **a full trading session replays in 6 minutes at midnight**, with real price movement, real gaps, real wicks. You can watch your stop losses trigger, watch auto-square-off fire, watch your P&L move — all offline, all repeatable, all at 1 AM.

Recording script:

```bash
npm run record:day -- --date 2026-09-15 --symbols fixtures/symbols.txt
# → fixtures/days/2026-09-15.json
```

Record two or three days with different characters: a trending day, a choppy day, and a gap-down day. Those three fixtures will catch most of your bugs.

---

## D.4 Seam 3 — Identity

### The problem

Logging in every reload is friction. Worse: using your *real* account for testing puts fake trades in the dataset that is the entire point of the project.

### The fix: dev auto-login

```typescript
// lib/auth/dev-session.ts
export async function getCurrentUser() {
  if (process.env.NODE_ENV !== 'production' && process.env.TV_DEV_USER) {
    return getUserByEmail(process.env.TV_DEV_USER);
  }
  return getSessionUser();          // real Auth.js path
}
```

```bash
TV_DEV_USER="dev-trader@local" npm run dev
```

Instant session, no login screen, no cookies to clear.

### Hard guard rails

```typescript
// lib/env.ts — imported at app boot, runs once
const DEV_ONLY = ['TV_DEV_USER', 'TV_FIXED_TIME', 'TV_PROVIDER', 'TV_SCALE'];

if (process.env.NODE_ENV === 'production') {
  for (const key of DEV_ONLY) {
    if (process.env[key]) {
      throw new Error(`FATAL: ${key} set in production. Refusing to start.`);
    }
  }
}
```

**The app should refuse to boot rather than run in production with a fake clock or a bypassed login.** Loud failure beats silent compromise.

Plus a visual guard: when any dev override is active, render a fixed banner.

```
⚠ DEV MODE · user=dev-trader@local · clock=2026-09-15 10:32 IST · data=replay
```

You want to be physically unable to confuse dev and real.

---

## D.5 Database environments

Three databases, never mixed.

| Env | Database | Purpose | Resettable |
|---|---|---|---|
| `test` | Local Postgres in Docker, or a throwaway Neon branch | Automated tests | Wiped before every run |
| `dev` | Neon branch `dev` | Your local coding | Reset on demand |
| `prod` | Neon branch `main` | **Your real trading record** | **Never** |

### Why Neon branching matters here

(cite index="48-1">Neon's database branching uses copy-on-write storage to create a full, independent Postgres branch in under a second without duplicating data, and branches can be created via the dashboard, CLI, or API and deleted after use with zero lingering costs.</cite>

Practical workflow:

```bash
# Starting a risky schema change with Claude Code
neonctl branches create --name feat/bracket-orders --parent dev

# ... let Claude Code run migrations, break things, iterate ...

# Happy with it?
neonctl branches delete feat/bracket-orders   # then apply to dev properly
# Hate it?
neonctl branches delete feat/bracket-orders   # zero consequence
```

This is what makes agentic schema work safe. Claude Code can run destructive migrations against a branch you throw away.

> Check current free-tier branch limits before relying on many simultaneous branches.

### Connection safety

```typescript
// lib/db/index.ts
const url = process.env.DATABASE_URL!;

if (process.env.NODE_ENV === 'test' && !url.includes('test')) {
  throw new Error('Test run pointed at a non-test database. Aborting.');
}
```

Cheap insurance against the worst possible accident: a test suite calling `TRUNCATE` on your real trade history.

---

## D.6 Fixture users — the seed catalogue

Your `npm run seed` command should create several users, each representing a *state you need to test against.*

| Seed user | State | Tests |
|---|---|---|
| `empty@local` | Registered, ₹0 funds, no trades | Onboarding, empty states, zero-division in analytics |
| `funded@local` | ₹5,00,000, no positions | Order placement, fund checks |
| `broke@local` | ₹500 | Insufficient-funds rejection |
| `intraday@local` | 3 open MIS positions | Auto square-off, position screens |
| `holdings@local` | 5 CNC holdings, various P&L | Holdings screen, DP charges, corporate actions |
| `bracket@local` | 2 open bracket orders with SL/TP | Order engine, candle reconstruction |
| `analytics@local` | **200 closed trades over 6 months** | The entire analysis dashboard |
| `split@local` | Holding in a stock with a pending 1:5 split | Corporate action handling |

### The analytics user deserves special effort

You cannot build the analysis dashboard against three trades. You need a realistic distribution: winners, losers, streaks, a drawdown, varied hold times, varied setups, varied emotions.

Write a generator, not a fixture file:

```typescript
// scripts/seed/generate-history.ts
// Deterministic — seeded PRNG, same output every run
generateTradeHistory({
  user: 'analytics@local',
  seed: 42,                      // ← reproducible
  trades: 200,
  from: '2026-03-01',
  to: '2026-09-01',
  winRate: 0.42,
  avgWinR: 1.8,
  avgLossR: 1.0,
  styles: { INTRADAY: 0.5, SWING: 0.35, POSITIONAL: 0.15 },
  behaviours: {
    movesStopLoss: 0.15,         // so adherence metrics have signal
    revengeTrades: 0.10,
    holdsLosersLonger: true,     // so disposition effect shows up
  },
});
```

Seeding known behavioural flaws means you can **assert that your dashboard detects them.** If you generate 15% stop-loss moves and the dashboard reports 15%, your metric is correct. That's a real test, not eyeballing.

### Commands

```json
{
  "scripts": {
    "db:reset":    "drizzle-kit push --force && npm run db:seed",
    "db:seed":     "tsx scripts/seed/index.ts",
    "db:seed:analytics": "tsx scripts/seed/generate-history.ts",
    "db:snapshot": "pg_dump $DATABASE_URL > .snapshots/dev.sql",
    "db:restore":  "psql $DATABASE_URL < .snapshots/dev.sql"
  }
}
```

`npm run db:reset` should take under 10 seconds and give you a known world. Run it constantly.

---

## D.7 The test pyramid for this project

| Layer | Tool | Count | Speed | What |
|---|---|---|---|---|
| **Unit** | Vitest | 150+ | ms | Charge engine, money math, MarketClock, R-multiple, analytics formulas |
| **Integration** | Vitest + test DB | ~30 | seconds | Order→fill→position→ledger. Candle reconstruction. Square-off. |
| **E2E** | Playwright | 5–8 | ~1 min | Login → place order → see position → close → see it in history |

### Layer 1 — Unit tests (where most of your value is)

**The charge engine is 100% pure and should have brutal coverage.** Appendix A of the charter lists the reference cases. Add:

```typescript
describe('charges', () => {
  it.each(REFERENCE_CASES)('$name', ({ input, expected }) => {
    expect(calculateCharges(input, DEFAULT_PROFILE).totalPaise)
      .toBe(expected.totalPaise);
  });

  it('charges DP once for two sells of the same scrip on one day', () => {...});
  it('charges DP twice for two different scrips on one day', () => {...});
  it('omits DP entirely when dpEnabled is false', () => {...});
  it('caps intraday brokerage at ₹20', () => {...});
  it('does not cap when 0.03% is below ₹20', () => {...});
  it('never produces fractional paise', () => {...});
});
```

Property-based testing is worth it here:

```typescript
it('charges are always ≥ 0 and never exceed turnover', () => {
  fc.assert(fc.property(
    fc.integer({ min: 100, max: 100_000_000 }),   // turnover in paise
    fc.constantFrom('BUY', 'SELL'),
    fc.constantFrom('CNC', 'MIS'),
    (turnover, side, product) => {
      const c = calculateCharges({ turnover, side, product }, PROFILE);
      expect(c.totalPaise).toBeGreaterThanOrEqual(0);
      expect(c.totalPaise).toBeLessThan(turnover);
      expect(Number.isInteger(c.totalPaise)).toBe(true);
    }
  ));
});
```

That one test catches an entire class of bugs you'd never write cases for.

### Layer 2 — Integration tests

These use a real test database, a `FixedClock`, and a `FixtureProvider`. Structure:

```typescript
beforeEach(async () => {
  await resetTestDb();
  clock  = new FixedClock(new Date('2026-09-15T10:00:00+05:30'));
  quotes = new FixtureProvider(BASE_PRICES);
  ctx    = buildContext({ clock, quotes, db: testDb });
});

it('debits funds, creates position, and writes ledger atomically', async () => {
  const before = await getBalance(user);
  await placeOrder(ctx, { symbol: 'RELIANCE', qty: 50, side: 'BUY', product: 'CNC' });

  const after = await getBalance(user);
  const charges = await getLastChargeBreakdown(user);
  expect(after).toBe(before - (50 * 125_750) - charges.totalPaise);

  const ledger = await getLedger(user);
  expect(ledger.at(-1)!.balanceAfter).toBe(after);   // running balance intact
});

it('rolls back completely if charge calculation throws', async () => {...});
it('squares off open MIS positions at 15:20', async () => {
  clock.set(new Date('2026-09-15T15:20:00+05:30'));
  await runSquareOffJob(ctx);
  expect(await openMisPositions(user)).toHaveLength(0);
});
```

The atomicity test matters enormously. A crash between "debit funds" and "create position" silently loses money from your ledger.

### Layer 3 — E2E (keep it small)

Playwright, running against a seeded dev DB with a fixed clock. Five to eight tests, covering only paths where the *integration between layers* could break:

1. Login → dashboard loads
2. Search → add to watchlist → LTP renders
3. Place a market buy → position appears → charges shown match the preview
4. Close position → P&L in history matches expectation
5. Analytics dashboard renders without crashing on the `analytics@local` fixture
6. CSV export downloads and parses
7. Mobile viewport (380px) — trade window opens as a sheet and is usable

E2E tests are slow and brittle. Resist writing more.

---

## D.8 The dev toolbar

A dev-only floating panel. This is what turns "restart the server with different env vars" into "click a button."

```
┌─── DEV ────────────────────────────────┐
│ Clock  2026-09-15 10:32 IST  [NORMAL]  │
│  [pre-open][open][15:18][15:22][closed]│
│  [+1m] [+15m] [+1h] [next day]         │
│                                        │
│ Data   ● fixture  ○ replay  ○ live     │
│ Replay [2026-09-15 ▾]  speed [60x ▾]   │
│  [▶ play] [⏸] [⏭ +5min]                │
│                                        │
│ User   dev-trader@local        [switch]│
│ Funds  ₹5,00,000        [set] [+1L]    │
│                                        │
│ [reset db] [reseed] [snapshot][restore]│
└────────────────────────────────────────┘
```

Gate the whole component:

```tsx
{process.env.NODE_ENV !== 'production' && <DevToolbar />}
```

Build this in Phase 1. It will pay for itself within a week — every hour you'd otherwise spend restarting servers and hand-editing the database goes away.

---

## D.9 Scenario catalogue

The specific situations you must be able to reach on demand. Keep this list in the repo and tick them off.

> **Source of truth: `lib/dev/scenarios.ts`.** Each entry there is one of these
> lines made executable — "Test now" on `/dev`, a curl to `/dev/api`, or an
> integration test all apply the same scenario. Ticks below mirror `status:
> 'ready'` in that file. See `docs/dev-tools.md`.

### Market state
- [x] Pre-open (09:05) — orders queue, no fills
- [x] Just opened (09:16)
- [x] Mid-session (12:30)
- [x] Just before square-off (15:18)
- [x] During square-off window (15:22)
- [x] After close (17:00) — orders queue for tomorrow
- [x] Weekend
- [x] Trading holiday
- [ ] Muhurat session (unusual hours)

### Price behaviour
- [ ] Price rises steadily → target hits
- [ ] Price falls steadily → SL hits
- [ ] Gap down at open, below your SL → fills at open, not at SL
- [ ] Single candle touches both SL and target → conservative rule (SL first)
- [ ] Price never moves → position stays open
- [ ] Data source returns an error mid-session
- [ ] Data source returns a stale timestamp

### Account state
- [x] Zero funds
- [x] Insufficient funds for order
- [ ] Exactly enough for the order but not the charges ← **easy bug**
- [ ] Large portfolio with mixed P&L
- [x] No trade history (analytics empty state)
- [ ] Single trade (division-by-zero in ratio metrics) ← **easy bug**

### Charges
- [ ] Delivery buy, delivery sell (DP applies)
- [ ] Two sells of one scrip, same day (DP once)
- [ ] Two scrips sold same day (DP twice)
- [ ] DP toggled off
- [ ] Intraday round trip
- [ ] Tiny order where 0.03% < ₹20
- [ ] Huge order where cap binds
- [ ] Charges exceed gross profit (net negative from a gross-positive trade)

### Corporate actions
- [ ] 1:5 split on an open holding
- [ ] 1:1 bonus
- [ ] Dividend credited
- [ ] Symbol change

### Interface
- [ ] 380px viewport
- [ ] Split-screen ~600px
- [ ] Dark mode / light mode / system
- [ ] PWA installed, standalone display
- [ ] Offline — stale prices clearly marked

---

## D.10 The Claude Code verification loop

This is the point of the whole appendix. Claude Code works far better when it can check its own output, and everything above exists to make that possible.

### What Claude Code needs

A command that returns pass/fail **without** network, market hours, your credentials, or your real data:

```bash
npm run verify   # typecheck && lint && test
```

If that works, Claude Code can iterate autonomously. If it doesn't, you're the verification loop and every mistake waits for you to notice it.

### How to prompt

```
Implement bracket order support in lib/orders/.

Requirements are in docs/charter.md §5.4.
Tests go in lib/orders/__tests__/bracket.test.ts.
Use FixedClock and FixtureProvider — no network calls in tests.

Cover these cases:
- target hits before SL
- SL hits before target
- both touched in the same candle (SL wins)
- gap opens past the SL (fills at open price, not SL price)
- neither hits before session close (position carries or squares off by product)

Run `npm run verify` and iterate until it passes. Show me the output.
```

That's the closed loop: Claude writes, runs, reads the failure, fixes, repeats. You review the evidence.

### Writing tests first

For anything involving money or time, **write the test before you let Claude write the implementation.** You author the expected values by hand — that's how you learn the domain, and it's how you catch the case where Claude's code and Claude's test are wrong in the same direction.

### Context economy

Testing infrastructure also saves your Pro-plan usage. A session that can run `npm run verify` converges in two or three turns. A session where Claude has to ask you "does this look right?" burns turns on round trips. **Building the test harness in Phase 0 reduces the token cost of every subsequent phase.**

---

## D.11 Protecting your real data

The charter's honesty principle says your trade history must be immutable. Testing is the main threat to that.

| Rule | Enforcement |
|---|---|
| Never point `NODE_ENV=development` at the prod branch | Startup assertion on `DATABASE_URL` |
| Never run tests against a non-test DB | Startup assertion in `lib/db` |
| Never use your real account for feature testing | Use `TV_DEV_USER` |
| Never let a dev override reach production | `lib/env.ts` refuses to boot |
| Back up before any schema migration | `npm run db:snapshot` in the migration script |
| Tag every seeded row | `is_seed_data BOOLEAN DEFAULT false` |

That last one is a cheap insurance policy. If test data ever does leak into prod, one query finds and removes it:

```sql
SELECT count(*) FROM trades WHERE is_seed_data = true;  -- must be 0 in prod
```

Add it to a health-check endpoint and have the nightly job alert if it's ever non-zero.

---

## D.12 `package.json` scripts

```json
{
  "scripts": {
    "dev":            "next dev",
    "dev:market":     "TV_FIXED_TIME=2026-09-15T10:32:00+05:30 TV_DEV_USER=dev-trader@local TV_PROVIDER=replay next dev",
    "dev:closed":     "TV_FIXED_TIME=2026-09-15T17:00:00+05:30 TV_DEV_USER=dev-trader@local next dev",
    "dev:squareoff":  "TV_FIXED_TIME=2026-09-15T15:18:00+05:30 TV_DEV_USER=intraday@local TV_PROVIDER=replay next dev",

    "test":           "vitest run",
    "test:watch":     "vitest",
    "test:e2e":       "playwright test",
    "typecheck":      "tsc --noEmit",
    "lint":           "eslint .",
    "verify":         "npm run typecheck && npm run lint && npm run test",

    "db:reset":       "drizzle-kit push --force && npm run db:seed",
    "db:seed":        "tsx scripts/seed/index.ts",
    "db:snapshot":    "tsx scripts/db/snapshot.ts",
    "db:restore":     "tsx scripts/db/restore.ts",

    "record:day":     "tsx scripts/market/record-day.ts"
  }
}
```

`npm run dev:market` at 1 AM gives you a live-feeling mid-session market. That's your midnight problem solved in one command.

---

## D.13 Additions to `CLAUDE.md`

```markdown
# Testing & dev environment

- IMPORTANT: `new Date()` / `Date.now()` are BANNED outside lib/time/clock.ts.
  All time comes from the injected `Clock`. Market-hours logic uses `MarketClock`.
- IMPORTANT: All market data goes through the `QuoteProvider` interface.
  Tests use `FixtureProvider`. Never call Yahoo in a test.
- Tests must run offline, with no market open, and in under 10 seconds.
- Verification command: `npm run verify` (typecheck + lint + test).
  Run it and iterate until green before telling me something is done.
- Unit tests for anything pure (charges, money, metrics).
  Integration tests for anything touching the DB, using the test database only.
  E2E only for the ~7 critical paths in docs/testing.md.
- Seed data must be deterministic (seeded PRNG). Same input, same output.
- Every seeded row sets is_seed_data = true.
- Never write a test that mutates the dev or prod database.
```

---

## D.14 Build order

Slot this into Phase 0 and 1 of the roadmap.

**Phase 0 additions**
- [ ] `Clock` interface + `SystemClock` + `FixedClock` + ESLint ban on `new Date()`
- [ ] `MarketClock` + holiday seed
- [ ] `QuoteProvider` interface + `FixtureProvider`
- [ ] Test DB setup + `resetTestDb()`
- [ ] `npm run verify`
- [ ] Charge engine tests (150+ cases)

**Phase 1 additions**
- [ ] Dev auto-login + `lib/env.ts` guards + dev banner
- [ ] Seed users (the catalogue in D.6)
- [ ] `npm run db:reset`
- [ ] Dev toolbar
- [ ] `record:day` script + one recorded day committed

**Phase 2 additions**
- [ ] `ReplayProvider` + `ScaledClock`
- [ ] Integration test suite for the order engine
- [ ] `generate-history.ts` for the analytics fixture

**Phase 4 additions**
- [ ] Playwright E2E suite

---

*The honest framing: this appendix adds roughly a week to Phase 0 and 1. It will save you considerably more than a week by Phase 3, and it is the difference between Claude Code being able to verify its own work and you being the bottleneck on every change.*
