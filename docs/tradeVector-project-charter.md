# TradeVector — Project Charter & Technical Specification

**Version:** 0.1 (Initialisation)
**Date:** September 2026
**Status:** Pre-development. This document is the map, not the territory. Expect to revise it.

---

## Table of contents

**Part I — Foundations**
1. [Project charter](#1-project-charter)
2. [What "realism" actually means](#2-what-realism-actually-means)
3. [⚠️ The critical constraint: market data](#3-️-the-critical-constraint-market-data)

**Part II — Domain**
4. [The charges engine](#4-the-charges-engine)
5. [Order lifecycle and execution model](#5-order-lifecycle-and-execution-model)
6. [Corporate actions — the silent killer](#6-corporate-actions--the-silent-killer)
7. [Market calendar and session rules](#7-market-calendar-and-session-rules)

**Part III — Technical**
8. [Tech stack decision](#8-tech-stack-decision)
9. [Database schema](#9-database-schema)
10. [Money representation — non-negotiable rules](#10-money-representation--non-negotiable-rules)
11. [Background jobs without background jobs](#11-background-jobs-without-background-jobs)
12. [Hosting and deployment](#12-hosting-and-deployment)

**Part IV — Product**
13. [UI/UX specification](#13-uiux-specification)
14. [PWA and responsive requirements](#14-pwa-and-responsive-requirements)
15. [The analysis dashboard](#15-the-analysis-dashboard)
16. [Export: CSV vs Excel](#16-export-csv-vs-excel)

**Part V — Execution**
17. [What you missed](#17-what-you-missed)
18. [Build roadmap](#18-build-roadmap)
19. [Claude Code strategy for this project](#19-claude-code-strategy-for-this-project)
20. [Open decisions — resolve before Phase 1](#20-open-decisions--resolve-before-phase-1)

---

# Part I — Foundations

## 1. Project charter

### The problem

Paper trading platforms lie to you. They show you a clean P&L that ignores the 8–12 line items the exchange, government, and broker actually deduct. A trader who practices on a frictionless simulator develops a strategy that's profitable in simulation and unprofitable in reality — because the strategy never had to clear the cost hurdle.

The DP charge you discovered is the textbook example: ₹13 + GST per scrip per selling day, flat, regardless of quantity. On a ₹5,000 delivery position it's a 0.3% tax on your capital that no simulator warns you about.

### What TradeVector is

A **cost-honest trading simulator** for NSE and BSE equity, built to measure one thing precisely: *your prediction accuracy, net of the friction that reality imposes.*

### What TradeVector is not

- Not a broker. No real money, no real orders, no regulatory surface.
- Not a charting platform. TradingView exists and is free.
- Not a social/leaderboard product. Single-operator tool first.
- Not a backtesting engine (at least not in v1). Forward-testing only.

### Primary success criteria

| # | Criterion | How you'll know |
|---|---|---|
| 1 | Charge calculation matches Zerodha's calculator to the paisa | Side-by-side test against zerodha.com's brokerage calculator for 20 trade shapes |
| 2 | You can answer "what is my real edge?" with a number | Dashboard shows net expectancy in ₹ and R |
| 3 | Every trade is permanently, honestly recorded | Append-only ledger, server timestamps, no retroactive edits |
| 4 | Works on your phone during market hours | PWA installable, usable on a 380px viewport |
| 5 | Data survives the project | One-click CSV export you can open in Google Sheets |

### Anti-goals (say no to these in v1)

- Options and futures (the charge math is different, the margin math is much harder)
- Real-time tick streaming (see section 3)
- Multi-user leaderboards
- Mobile native apps
- Charts

---

## 2. What "realism" actually means

You've identified charges as the realism gap. That's the most under-served one, but it's one of six. Ranking them by how much they distort your results:

| Rank | Realism dimension | Distortion if ignored | v1 priority |
|---|---|---|---|
| 1 | **Fill price** | You "buy at LTP." Real fills happen at the ask, not the last traded price. On illiquid stocks this is a 0.5–2% instant loss you never see. | **Must model** |
| 2 | **Charges** | Your stated problem. 0.1–2.5% of turnover depending on trade shape. | **Must model** |
| 3 | **Data latency** | If your LTP is 15 minutes old, your "intraday entry at 10:32" actually happened at a price the market left behind. | **Must disclose** (see §3) |
| 4 | **Corporate actions** | A 1:5 split turns a ₹2,500 holding into ₹500 and your P&L into garbage. Silent and catastrophic for long-term tracking. | **Must handle** |
| 5 | **Circuit limits & liquidity** | You "buy" 10,000 shares of a stock that trades 400 shares a day. | Phase 3 |
| 6 | **Settlement (T+1)** | Sell proceeds aren't instantly re-tradeable in reality. | Phase 3, optional toggle |

### The honesty principle

Because this is a self-measurement tool, **the enemy is you**. Every affordance that lets you edit history, back-date a trade, or retry a losing entry destroys the data you're building. Design for immutability:

- Orders and trades are **append-only**. Corrections are new rows (reversals), never `UPDATE`s.
- Timestamps come from the **server**, never the client.
- No "delete trade" button. A `void` flag with a reason, visible in exports.
- The journal entry for a trade locks once the position is opened. You record your thesis *before* you know the outcome, or it's worthless.

This is the single design decision that determines whether TradeVector teaches you anything.

---

## 3. ⚠️ The critical constraint: market data

**Read this section before choosing anything else.** It constrains your entire product.

### The finding

Free market data for Indian equities is **delayed, not real-time**. Yahoo Finance — the only genuinely free, no-key, no-cost source covering the full NSE (`.NS`) and BSE (`.BO`) universe — explicitly labels Indian quotes as delayed. <cite index="60-1">Yahoo Finance shows NSE quotes marked as a delayed quote in INR.</cite> NSE's own official delayed product is generated on a 15-minute lag. <cite index="54-1">NSE's 15-minute delayed snapshot data product provides files generated with a 15-minute delay on a regular 1-minute interval basis.</cite>

Real-time NSE data is a **licensed, paid product**. <cite index="54-1">NSE's real-time feed is delivered in multicast format over a dedicated leased-line circuit owned by the customer</cite> — that's institutional infrastructure, not a hobby project.

### What this means for you

| Your feature | Impact |
|---|---|
| Long-term / positional trading | **No impact.** A 15-min delay is noise on a multi-week hold. |
| Swing trading | **Minimal impact.** Entry a few ticks off is within your normal slippage. |
| **Intraday trading** | **Severe.** Your entry and exit prices are systematically wrong. You cannot honestly measure intraday accuracy on delayed data. |
| Stop-loss / take-profit triggers | **Severe if evaluated live.** A delayed price means your SL triggers late and at the wrong price. |

### Your options

**Option A — Delayed data, honest labelling (recommended for v1)**

Use Yahoo Finance. Display a permanent, unmissable badge: `DELAYED ~15 MIN`. Show the quote timestamp next to every price.

- Cost: ₹0
- Coverage: full NSE + BSE via `.NS` / `.BO` suffixes
- Honest for: delivery, swing, positional
- Dishonest for: scalping, tight intraday

**Option B — Broker API for real-time (the real fix)**

Several Indian brokers expose free market-data APIs to account holders. <cite index="38-1">ICICI Direct's Breeze API advertises no charges to connect systems, create apps, or access historical data, and provides second-level LTP data and streaming OHLC.</cite> Zerodha's Kite Connect provides real-time WebSocket ticks but charges a monthly subscription.

- Cost: ₹0–₹2,000/month depending on broker
- Requires: an actual demat account with that broker
- Note: <cite index="38-1">SEBI's framework makes a static IP mandatory for API-based trading from 1 April 2026</cite> — check whether this applies to data-only (non-order-placing) API use before relying on it.

**Option C — Hybrid (the smart play)**

- **Live view:** delayed Yahoo LTP, clearly labelled.
- **Trade settlement:** when you place an intraday order, don't settle it against the delayed LTP. Instead, **reconstruct the fill from 1-minute historical candles** once that minute's data is available. Your 10:32 order fills at the actual 10:32 price, retrieved at 10:47.
- **SL/TP evaluation:** run against the historical 1-minute high/low series, not against a polled live price. This is *more* accurate than naive live polling, and it needs no background worker at all (see §11).

**Option C is the architecture I'd build.** It converts your biggest weakness into a strength: you get correct fill prices *and* eliminate the background-job problem you were worried about.

### Legal and ToS note

NSE and BSE retain rights over their market data. Scraping `nseindia.com` endpoints directly is against their terms and the endpoints break frequently by design (rotating cookies, bot detection). Community libraries that do this exist but carry explicit disclaimers — <cite index="59-1">nsetools states it is not affiliated with or endorsed by NSE, that NSE retains all rights over its proprietary data, and that users are responsible for compliance with the data provider's terms of service.</cite>

For a personal, non-commercial, single-user tool this is low-risk, but:
- Don't redistribute the data
- Don't make the app publicly signup-able while serving exchange data
- Keep a disclaimer in the footer
- Prefer Yahoo (which has its own licensing with exchanges) over direct NSE scraping

---

# Part II — Domain

## 4. The charges engine

This is the heart of the product. Build it first, build it standalone, and test it to death before any UI exists.

### 4.1 The charge stack (equity, as of 2026)

Every equity trade passes through up to seven deductions. Values below reflect Zerodha's published structure; treat them as **defaults**, all user-overridable per your requirement.

| # | Charge | Delivery (CNC) | Intraday (MIS) | Side |
|---|---|---|---|---|
| 1 | **Brokerage** | ₹0 | 0.03% or ₹20, whichever is **lower**, per executed order | Both |
| 2 | **STT** | 0.1% | 0.025% | Delivery: **both sides**. Intraday: **sell only** |
| 3 | **Exchange transaction charge** | ~0.00297% (NSE) | ~0.00297% (NSE) | Both |
| 4 | **SEBI turnover fee** | ₹10 per crore (0.0001%) | ₹10 per crore | Both |
| 5 | **Stamp duty** | 0.015% (₹1,500/cr) | 0.003% (₹300/cr) | **Buy only** |
| 6 | **GST** | 18% on (brokerage + SEBI + exchange txn) | Same | Both |
| 7 | **DP charge** | ₹13 + GST ≈ ₹15.34 per scrip per day | **N/A** | **Sell only** |

Sources: <cite index="33-1">For equity delivery, STT is charged at 0.1% of total traded value on buy and sell; for equity intraday, STT is 0.025% on the sell side only. SEBI charges are ₹10 per crore traded. Stamp duty is 0.015% (₹1,500 per crore) on delivery and 0.003% (₹300 per crore) on intraday, charged on the buy side only in both cases.</cite> <cite index="23-1">The DP fee is ₹15.34 including GST per scrip per day for debiting securities from the demat account, and 18% GST applies to brokerage, SEBI charges, AMC and transaction fees.</cite>

> **Note on the April 2026 STT change:** <cite index="35-1">From 1 April 2026, STT on futures increased to 0.05% on the sell side and options STT to 0.15% on the sell side of premium.</cite> This affects derivatives only — equity rates are unchanged. Since v1 is equity-only, you're unaffected, but note it if you expand.

### 4.2 Worked example — validate your engine against this

Buy ₹1,00,000 of stock, intraday:

```
Brokerage        = min(100000 × 0.0003, 20)  = ₹20.00
Transaction chg  = 100000 × 0.0000297        = ₹2.97
STT              = ₹0 (buy side, intraday)   = ₹0.00
SEBI charges     = 100000 × 0.000001         = ₹0.10  (+GST → ₹0.12)
GST              = 0.18 × (20 + 0.12 + 2.97) = ₹4.16
Stamp duty       = 100000 × 0.00003          = ₹3.00
                                             ─────────
Total                                        ≈ ₹30.25
```

<cite index="23-1">This matches the published breakdown: brokerage ₹20, transaction charge ₹2.97, STT ₹0 on a buy-side trade, SEBI charges ₹0.12, GST ₹4.16, and stamp duty ₹3.00.</cite>

Full round-trip reference point: <cite index="32-1">on a 100-share intraday trade bought at ₹1,000 and sold at ₹1,010, brokerage comes to ₹40 and total charges across brokerage, STT, exchange fees, SEBI fee, stamp duty and GST add up to ₹82.72 — turning a ₹1,000 gross profit into ₹917.28 net.</cite>

**Use that second example as your primary unit test.** If your engine returns ₹82.72 for that trade shape, your math is right.

### 4.3 Engine design

```
┌─────────────────────────────────────────────────┐
│  ChargeProfile (user-editable, versioned)       │
│  ─────────────────────────────────────────────  │
│  brokerage_intraday_pct     0.0003              │
│  brokerage_intraday_cap     2000 (paise = ₹20)  │
│  brokerage_delivery_pct     0                   │
│  stt_delivery_pct           0.001               │
│  stt_intraday_sell_pct      0.00025             │
│  exchange_txn_nse_pct       0.0000297           │
│  exchange_txn_bse_pct       ...                 │
│  sebi_fee_pct               0.000001            │
│  stamp_delivery_buy_pct     0.00015             │
│  stamp_intraday_buy_pct     0.00003             │
│  gst_pct                    0.18                │
│  dp_charge_paise            1300                │
│  dp_gst_applies             true                │
│  dp_enabled                 true  ← your toggle │
└─────────────────────────────────────────────────┘
                      │
                      ▼
        calculateCharges(trade, profile) → ChargeBreakdown
```

**Critical design rules:**

1. **`ChargeProfile` is versioned and snapshotted onto every trade.** If you change your DP setting in March, your January trades must still show January's numbers. Store the resolved breakdown on the trade row, not a foreign key to a mutable profile.

2. **DP charge is per scrip per day, not per trade.** If you sell RELIANCE twice on the same day, you pay ₹15.34 once, not twice. This requires a day-level aggregation, not a per-trade calculation. Easy to get wrong.

3. **Rounding.** Exchange transaction charges are rounded to the nearest paisa. Decide your rounding rule once and apply it consistently. Round at the end of each individual charge, then sum — not the other way around.

4. **Pure function, zero dependencies.** `calculateCharges` should take plain data and return plain data. No DB calls, no network. This makes it trivially testable and lets you run it on both client (for the preview in the order window) and server (for the authoritative record).

5. **Show the break-even.** Every order preview should display: *"This trade needs a ₹X move (Y%) to break even."* This is the number that will actually change your behaviour.

### 4.4 Charges you should also model (Phase 2)

| Charge | When | Amount |
|---|---|---|
| **Auto square-off penalty** | Intraday position not closed by ~3:20 PM | <cite index="26-1">₹50 + GST per order when squared off by the auto-square-off system</cite> |
| **Demat AMC** | Annual | <cite index="24-1">First year free for new resident individual accounts; from year 2, ₹300/year + 18% GST for non-BSDA accounts</cite> |
| **Negative balance brokerage** | Account in debit | <cite index="33-1">₹40 per executed order instead of ₹20 when the account has a negative balance</cite> |

The auto square-off one matters for behaviour training — it punishes you for the exact bad habit (holding an intraday loser past the bell hoping it recovers) that costs real traders money.

---

## 5. Order lifecycle and execution model

### 5.1 Order state machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT: user opens trade window
    DRAFT --> VALIDATED: funds + qty + price checks pass
    DRAFT --> REJECTED: insufficient funds / invalid qty
    VALIDATED --> PENDING: user confirms
    PENDING --> OPEN: market order, session live
    PENDING --> QUEUED: placed outside market hours
    QUEUED --> OPEN: next session open
    OPEN --> FILLED: fill price resolved
    OPEN --> PARTIAL: partial fill (Phase 3)
    PARTIAL --> FILLED
    OPEN --> CANCELLED: user cancels
    OPEN --> EXPIRED: day order, session ended
    FILLED --> [*]
    REJECTED --> [*]
    CANCELLED --> [*]
    EXPIRED --> [*]
```

### 5.2 Position lifecycle

```mermaid
stateDiagram-v2
    [*] --> OPEN: entry filled
    OPEN --> OPEN: add to position / partial exit
    OPEN --> SL_HIT: stop loss triggered
    OPEN --> TP_HIT: take profit triggered
    OPEN --> MANUAL_EXIT: user closes
    OPEN --> AUTO_SQUAREOFF: intraday, 3:20 PM
    SL_HIT --> CLOSED
    TP_HIT --> CLOSED
    MANUAL_EXIT --> CLOSED
    AUTO_SQUAREOFF --> CLOSED
    CLOSED --> [*]
```

### 5.3 Fill price model — the thing most simulators fake

You said "fetch LTP, buy at LTP." **Don't.** LTP is the price of the *last completed trade*, which may have been a buy or a sell. Your actual fill happens at the opposite side of the book.

| Model | Realism | Complexity | Recommendation |
|---|---|---|---|
| Fill at LTP | Poor — systematically optimistic | Trivial | Never |
| Fill at LTP ± fixed slippage (e.g. 0.05%) | Decent | Trivial | **v1** |
| Fill at LTP ± tier-based slippage by liquidity | Good | Moderate | v2 |
| Fill at bid/ask from depth data | Excellent | Needs L2 data (paid) | Out of scope |

**v1 implementation:** a configurable `slippage_bps` in your settings (default 5 bps = 0.05%). Buys fill at `LTP × (1 + slippage)`, sells at `LTP × (1 - slippage)`. Show it as a line item in the order preview so you *see* the cost.

Tick size rounding: NSE equity ticks are ₹0.05 for most scrips. Round your computed fill to the nearest valid tick.

### 5.4 Order types for v1

| Type | Include in v1? | Notes |
|---|---|---|
| Market | ✅ | Fills immediately at LTP ± slippage |
| Limit | ✅ | Fills when price crosses; needs the historical-candle evaluation from §11 |
| Stop Loss (SL-M) | ✅ | Your stated requirement |
| Target / Take Profit | ✅ | Your stated requirement |
| Bracket (entry + SL + TP as one) | ✅ | This is what you actually want — enforces pre-commitment |
| Trailing SL | ❌ v2 | Meaningful complexity |
| GTT (Good Till Triggered) | ❌ v2 | |
| Cover Order | ❌ | |

**Bracket orders deserve emphasis.** Forcing yourself to define SL and target *at entry* is the single most valuable behavioural constraint the app can impose. It also gives you a clean **R-multiple** for every trade, which unlocks half the analytics in §15.

### 5.5 Product types

| Product | Meaning | Leverage | Auto square-off |
|---|---|---|---|
| **CNC** (delivery) | Held overnight, moves to holdings | 1x | No |
| **MIS** (intraday) | Must close same day | Configurable (real Zerodha gives up to 5x on some scrips) | Yes, ~3:20 PM |

**Decision required:** do you simulate intraday leverage? Real Kite does. If you don't, your position sizing practice won't transfer. If you do, you need a per-scrip margin table (Zerodha publishes one, it changes). 

*Recommendation:* v1 uses a single configurable global leverage multiplier for MIS (default 5x), not per-scrip. Simple, and it makes you feel the leverage effect without maintaining a margin file.

---

## 6. Corporate actions — the silent killer

**This is the most likely thing to silently destroy your data, and it wasn't in your brief.**

You hold 100 shares of a ₹2,400 stock. The company does a 1:5 split. Overnight the price becomes ₹480 and you now own 500 shares. If TradeVector doesn't know about the split:

- Your position shows a **-80% loss** that never happened
- Your accuracy metrics are permanently corrupted
- Your equity curve has a cliff in it

### Actions that affect your positions

| Action | Effect on holding | Effect on price |
|---|---|---|
| **Stock split** (1:5) | Qty × 5 | Price ÷ 5 |
| **Bonus issue** (1:1) | Qty × 2 | Price ÷ 2 |
| **Dividend** | Qty unchanged | Price drops ~dividend on ex-date; cash credited |
| **Rights issue** | Optional new shares at a discount | Complex |
| **Merger / demerger** | Position replaced by new entity/entities | Very complex |
| **Symbol change** | Same position, new ticker | Breaks your symbol lookup |
| **Delisting / suspension** | Position becomes untradeable | Price feed goes dead |

### v1 minimum viable handling

1. **Store the adjustment factor with every position.** When you detect a price gap that matches a known ratio (÷2, ÷5, ÷10), flag it for review rather than silently accepting it.
2. **Build a `corporate_actions` table** and a manual-entry screen. You won't have many holdings; entering a split by hand once a quarter is fine.
3. **Yahoo Finance auto-adjusts historical data for splits.** This is helpful for charts but *dangerous* for your ledger — your recorded entry price won't match adjusted history. Store both `entry_price_raw` and `entry_price_adjusted`.
4. **Dividends:** credit cash to the fund ledger on ex-date. Yahoo exposes dividend data. Even a rough implementation beats none, because dividends are a real part of delivery returns.

### Detection heuristic (cheap and effective)

Nightly, for every open holding: if `|today_open / yesterday_close - 1| > 0.25`, raise a flag in the UI: *"RELIANCE moved 40% overnight. Corporate action? [Split 1:_] [Bonus 1:_] [Real move — ignore]"*. One click, data stays clean.

---

## 7. Market calendar and session rules

### Sessions (IST)

| Session | Time | TradeVector behaviour |
|---|---|---|
| Pre-open | 09:00 – 09:15 | Orders queue, no fills |
| Normal | 09:15 – 15:30 | Live trading |
| Intraday square-off cutoff | ~15:20 | Auto-close MIS positions |
| Post-close | 15:40 – 16:00 | Out of scope v1 |
| Closed | All other times | Orders queue for next session |

### Holidays

NSE and BSE observe <cite index="42-1">roughly 14–16 trading holidays per year, more than most major markets</cite>. A scheduler that assumes any weekday is a trading day <cite index="42-1">will fire on Republic Day, Diwali, and a dozen other non-trading days</cite>.

You need a `market_holidays` table, seeded annually. Sources: NSE publishes the list each December. Also note **Muhurat trading** — a special one-hour Diwali session that is a trading day at an unusual time.

### Timezone discipline

- **Store all timestamps in UTC** in the database.
- **Render in IST** everywhere in the UI.
- Never do date arithmetic in local time. "Same trading day" for DP charges must be computed against IST calendar days, derived from UTC timestamps.

This bites everyone once. Get it right at schema time.

---

# Part III — Technical

## 8. Tech stack decision

### Recommended stack

| Layer | Choice | Why |
|---|---|---|
| **Framework** | Next.js 15+ (App Router), TypeScript | One repo = frontend + backend. Server Actions remove the need for a separate API layer. Best-in-class PWA support. Deploys free. |
| **Language** | TypeScript, strict mode | Money math and state machines are exactly where types save you |
| **Styling** | Tailwind CSS | Kite's UI is dense and utilitarian — Tailwind is built for that |
| **Components** | shadcn/ui | You own the code, no runtime dependency, dark/light theming built in |
| **State (server)** | TanStack Query | Polling, caching, stale-while-revalidate — exactly what LTP fetching needs |
| **State (client)** | Zustand | Lightweight, no boilerplate. For trade-window and watchlist UI state |
| **Database** | PostgreSQL on **Neon** | Relational, ACID, correct for a financial ledger |
| **ORM** | Prisma or Drizzle | Prisma: better DX, heavier. Drizzle: lighter, SQL-native, better for serverless cold starts. **Pick Drizzle** for this. |
| **Auth** | Auth.js (NextAuth) v5, credentials provider | Free, self-contained, no third-party dependency |
| **Validation** | Zod | Shared schemas between client and server |
| **Testing** | Vitest | Charge engine needs real unit tests |
| **Scheduling** | GitHub Actions cron (see §11) | Free, generous, independent of your host |

### Why Postgres, not MongoDB

Your data is fundamentally relational: users → orders → trades → positions → charges. You need transactions (a fill must atomically debit funds, create a trade, update a position, write a ledger row). You need referential integrity. You need `SUM()` and `GROUP BY` for the analytics dashboard.

MongoDB would be the wrong tool for a financial ledger. This isn't close.

### Neon vs Supabase

| | Neon | Supabase |
|---|---|---|
| Product | Pure Postgres | Postgres + auth + storage + realtime |
| Free tier | 0.5 GB storage, scale-to-zero | 500 MB database |
| Idle behaviour | <cite index="48-1">Suspends compute automatically after a configurable idle timeout, as short as 5 minutes, resuming on the next query typically in under 500ms</cite> | <cite index="48-1">Free-tier projects are paused after roughly one week of no activity</cite> |
| Killer feature | <cite index="48-1">Copy-on-write branching creates a full independent Postgres branch in under a second without duplicating data</cite> | Batteries included |
| Extra services needed | <cite index="46-1">Only PostgreSQL — you need Clerk/Auth0 for auth, S3 for storage, Pusher/Ably for realtime</cite> | None |

**Recommendation: Neon.** You don't need Supabase's auth/storage/realtime — Auth.js handles login, you have no file uploads, and you're polling not streaming. Neon's scale-to-zero fits a single-user app that's idle 20 hours a day, and the branching is genuinely useful when Claude Code is making schema changes you might want to throw away.

One caveat to plan for: <cite index="51-1">on Neon, hitting the compute or transfer limit suspends compute until the next billing period.</cite> Monitor it.

### Stack alternatives considered and rejected

| Alternative | Why not |
|---|---|
| React + separate Express backend | Two deploys, two repos, CORS, more surface for a solo dev. Next.js collapses this. |
| Django / FastAPI + React | Python is great for the data layer, but you'd run two runtimes. If you strongly prefer Python, do FastAPI + React — just accept the extra ops. |
| Spring Boot + React | You're learning Java this semester, so it's tempting. But it's the heaviest option and free hosting for JVM apps is scarce. Do a *different* project in Spring for coursework. |
| SQLite / Turso | Fine technically, but you want concurrent access from cron jobs + web. Postgres is the safer default. |
| Firebase | Document store, awkward for relational finance data, and vendor lock-in. |

---

## 9. Database schema

### 9.1 ER diagram

```mermaid
erDiagram
    USER ||--o{ FUND_TRANSACTION : makes
    USER ||--o{ ORDER : places
    USER ||--o{ POSITION : holds
    USER ||--o{ WATCHLIST : owns
    USER ||--|| CHARGE_PROFILE : configures
    USER ||--o{ LEDGER_ENTRY : accrues
    USER ||--o{ DAILY_SNAPSHOT : generates

    INSTRUMENT ||--o{ ORDER : "traded in"
    INSTRUMENT ||--o{ POSITION : "held in"
    INSTRUMENT ||--o{ WATCHLIST_ITEM : "listed in"
    INSTRUMENT ||--o{ CORPORATE_ACTION : "subject to"
    INSTRUMENT ||--o{ PRICE_CACHE : "quoted in"

    WATCHLIST ||--o{ WATCHLIST_ITEM : contains

    ORDER ||--o{ TRADE : "fills into"
    ORDER ||--o{ ORDER_MODIFICATION : "amended by"
    ORDER ||--o| JOURNAL_ENTRY : "documented by"

    TRADE ||--|| CHARGE_BREAKDOWN : "incurs"
    TRADE }o--|| POSITION : "affects"

    POSITION ||--o{ LEDGER_ENTRY : "generates"
```

### 9.2 Table definitions

```sql
-- ══════════════════════════════════════════════════
-- IDENTITY
-- ══════════════════════════════════════════════════

users (
  id                UUID PK
  email             TEXT UNIQUE NOT NULL
  password_hash     TEXT NOT NULL          -- argon2id
  display_name      TEXT
  base_currency     TEXT DEFAULT 'INR'
  timezone          TEXT DEFAULT 'Asia/Kolkata'
  theme_preference  TEXT DEFAULT 'system'  -- light | dark | system
  created_at        TIMESTAMPTZ NOT NULL
)

-- ══════════════════════════════════════════════════
-- INSTRUMENT UNIVERSE
-- ══════════════════════════════════════════════════

instruments (
  id                BIGSERIAL PK
  symbol            TEXT NOT NULL          -- 'RELIANCE'
  exchange          TEXT NOT NULL          -- 'NSE' | 'BSE'
  yahoo_symbol      TEXT NOT NULL          -- 'RELIANCE.NS'
  isin              TEXT                   -- for DP charge grouping & CA matching
  company_name      TEXT NOT NULL
  series            TEXT                   -- 'EQ', 'BE', 'SM' ...
  lot_size          INT DEFAULT 1
  tick_size_paise   INT DEFAULT 5          -- ₹0.05
  is_active         BOOLEAN DEFAULT true
  delisted_on       DATE
  updated_at        TIMESTAMPTZ
  UNIQUE (symbol, exchange)
  INDEX on (symbol)
  INDEX on (isin)
)

price_cache (
  instrument_id     BIGINT FK
  ltp_paise         BIGINT NOT NULL
  prev_close_paise  BIGINT
  day_open_paise    BIGINT
  day_high_paise    BIGINT
  day_low_paise     BIGINT
  volume            BIGINT
  quote_time        TIMESTAMPTZ NOT NULL   -- source timestamp, NOT fetch time
  fetched_at        TIMESTAMPTZ NOT NULL
  source            TEXT                   -- 'yahoo'
  PRIMARY KEY (instrument_id)
)

market_holidays (
  holiday_date      DATE PK
  exchange          TEXT
  description       TEXT
)

corporate_actions (
  id                BIGSERIAL PK
  instrument_id     BIGINT FK
  action_type       TEXT    -- SPLIT | BONUS | DIVIDEND | RIGHTS | MERGER | SYMBOL_CHANGE
  ex_date           DATE NOT NULL
  ratio_from        INT     -- split 1:5 → from=1, to=5
  ratio_to          INT
  amount_paise      BIGINT  -- for dividends
  notes             TEXT
  applied_at        TIMESTAMPTZ
)

-- ══════════════════════════════════════════════════
-- MONEY
-- ══════════════════════════════════════════════════

fund_transactions (
  id                BIGSERIAL PK
  user_id           UUID FK
  txn_type          TEXT    -- DEPOSIT | WITHDRAWAL
  amount_paise      BIGINT NOT NULL CHECK (amount_paise > 0)
  note              TEXT
  created_at        TIMESTAMPTZ NOT NULL
)

ledger_entries (                          -- APPEND ONLY. Never UPDATE.
  id                BIGSERIAL PK
  user_id           UUID FK
  entry_type        TEXT    -- DEPOSIT | WITHDRAWAL | TRADE_DEBIT | TRADE_CREDIT
                            -- | CHARGE | DIVIDEND | AMC | SQUAREOFF_PENALTY
  amount_paise      BIGINT NOT NULL       -- signed: negative = debit
  balance_after     BIGINT NOT NULL       -- running balance, for audit
  reference_type    TEXT                  -- 'trade' | 'fund_txn' | ...
  reference_id      BIGINT
  description       TEXT
  created_at        TIMESTAMPTZ NOT NULL
  INDEX on (user_id, created_at)
)

-- ══════════════════════════════════════════════════
-- CHARGES
-- ══════════════════════════════════════════════════

charge_profiles (
  id                    BIGSERIAL PK
  user_id               UUID FK
  version               INT NOT NULL
  is_active             BOOLEAN
  name                  TEXT                -- 'Zerodha defaults'

  brokerage_del_bps         NUMERIC DEFAULT 0
  brokerage_intra_bps       NUMERIC DEFAULT 3      -- 0.03%
  brokerage_intra_cap_paise BIGINT  DEFAULT 2000   -- ₹20
  stt_delivery_bps          NUMERIC DEFAULT 10     -- 0.1%
  stt_intraday_sell_bps     NUMERIC DEFAULT 2.5    -- 0.025%
  exch_txn_nse_bps          NUMERIC DEFAULT 0.297
  exch_txn_bse_bps          NUMERIC DEFAULT 0.375
  sebi_fee_bps              NUMERIC DEFAULT 0.01   -- ₹10/crore
  stamp_del_buy_bps         NUMERIC DEFAULT 1.5    -- 0.015%
  stamp_intra_buy_bps       NUMERIC DEFAULT 0.3    -- 0.003%
  gst_pct                   NUMERIC DEFAULT 18
  dp_charge_paise           BIGINT  DEFAULT 1300   -- ₹13
  dp_gst_applies            BOOLEAN DEFAULT true
  dp_enabled                BOOLEAN DEFAULT true   -- ← your toggle
  slippage_bps              NUMERIC DEFAULT 5
  squareoff_penalty_paise   BIGINT  DEFAULT 5000   -- ₹50
  mis_leverage              NUMERIC DEFAULT 5
  created_at                TIMESTAMPTZ
)

charge_breakdowns (            -- immutable snapshot, one per trade
  trade_id              BIGINT PK FK
  brokerage_paise       BIGINT
  stt_paise             BIGINT
  exchange_txn_paise    BIGINT
  sebi_fee_paise        BIGINT
  stamp_duty_paise      BIGINT
  gst_paise             BIGINT
  dp_charge_paise       BIGINT
  slippage_cost_paise   BIGINT
  total_paise           BIGINT NOT NULL
  profile_version       INT NOT NULL       -- which profile generated this
  computed_at           TIMESTAMPTZ
)

-- ══════════════════════════════════════════════════
-- TRADING
-- ══════════════════════════════════════════════════

orders (
  id                  BIGSERIAL PK
  user_id             UUID FK
  instrument_id       BIGINT FK
  side                TEXT    -- BUY | SELL
  product             TEXT    -- CNC | MIS
  order_type          TEXT    -- MARKET | LIMIT | SL | SL_M | BRACKET
  quantity            INT NOT NULL CHECK (quantity > 0)
  limit_price_paise   BIGINT
  trigger_price_paise BIGINT
  stoploss_paise      BIGINT
  target_paise        BIGINT
  status              TEXT    -- DRAFT|PENDING|QUEUED|OPEN|PARTIAL
                              -- |FILLED|CANCELLED|REJECTED|EXPIRED
  rejection_reason    TEXT
  placed_at           TIMESTAMPTZ NOT NULL   -- SERVER TIME
  resolved_at         TIMESTAMPTZ
  parent_order_id     BIGINT FK              -- bracket children
  INDEX on (user_id, placed_at DESC)
  INDEX on (status) WHERE status IN ('OPEN','QUEUED')
)

order_modifications (          -- did you move your stop loss? this proves it
  id                BIGSERIAL PK
  order_id          BIGINT FK
  field_changed     TEXT       -- 'stoploss' | 'target' | 'quantity'
  old_value_paise   BIGINT
  new_value_paise   BIGINT
  reason            TEXT
  created_at        TIMESTAMPTZ NOT NULL
)

trades (                       -- actual executions. APPEND ONLY.
  id                  BIGSERIAL PK
  order_id            BIGINT FK
  user_id             UUID FK
  instrument_id       BIGINT FK
  side                TEXT
  product             TEXT
  quantity            INT NOT NULL
  fill_price_paise    BIGINT NOT NULL
  reference_ltp_paise BIGINT              -- LTP at decision time
  quote_time          TIMESTAMPTZ         -- age of the price used
  turnover_paise      BIGINT NOT NULL
  executed_at         TIMESTAMPTZ NOT NULL
  fill_method         TEXT                -- 'live_ltp' | 'candle_reconstruct'
  is_voided           BOOLEAN DEFAULT false
  void_reason         TEXT
  INDEX on (user_id, executed_at DESC)
  INDEX on (instrument_id, executed_at)
)

positions (
  id                    BIGSERIAL PK
  user_id               UUID FK
  instrument_id         BIGINT FK
  product               TEXT
  status                TEXT      -- OPEN | CLOSED
  quantity              INT
  avg_entry_paise       BIGINT
  avg_exit_paise        BIGINT
  realised_pnl_paise    BIGINT
  total_charges_paise   BIGINT
  net_pnl_paise         BIGINT
  planned_sl_paise      BIGINT    -- from the entry bracket — for R calc
  planned_target_paise  BIGINT
  risk_per_share_paise  BIGINT    -- |entry - planned_sl|
  r_multiple            NUMERIC   -- computed on close
  exit_reason           TEXT      -- SL_HIT|TP_HIT|MANUAL|AUTO_SQUAREOFF
  opened_at             TIMESTAMPTZ
  closed_at             TIMESTAMPTZ
  holding_period_sec    BIGINT
  trade_style           TEXT      -- INTRADAY | SWING | POSITIONAL (derived)
  INDEX on (user_id, status)
  INDEX on (user_id, closed_at DESC)
)

-- ══════════════════════════════════════════════════
-- BEHAVIOURAL LAYER  ← the part that makes you better
-- ══════════════════════════════════════════════════

journal_entries (
  id                  BIGSERIAL PK
  order_id            BIGINT FK UNIQUE
  user_id             UUID FK
  thesis              TEXT NOT NULL      -- WHY. Required before entry.
  setup_tag           TEXT               -- 'breakout'|'pullback'|'earnings'|...
  conviction          INT                -- 1-5
  emotion_pre         TEXT               -- calm|fomo|revenge|bored|confident
  emotion_post        TEXT               -- filled in after close
  mistakes            TEXT[]             -- ['moved_sl','oversized','no_plan']
  lesson              TEXT
  locked_at           TIMESTAMPTZ        -- thesis frozen once position opens
  created_at          TIMESTAMPTZ
)

watchlists (
  id          BIGSERIAL PK
  user_id     UUID FK
  name        TEXT NOT NULL
  sort_order  INT
)

watchlist_items (
  id              BIGSERIAL PK
  watchlist_id    BIGINT FK
  instrument_id   BIGINT FK
  sort_order      INT
  added_at        TIMESTAMPTZ
  UNIQUE (watchlist_id, instrument_id)
)

-- ══════════════════════════════════════════════════
-- ANALYTICS SUPPORT
-- ══════════════════════════════════════════════════

daily_snapshots (              -- for equity curve & drawdown
  id                    BIGSERIAL PK
  user_id               UUID FK
  snapshot_date         DATE NOT NULL
  cash_paise            BIGINT
  holdings_value_paise  BIGINT
  total_equity_paise    BIGINT
  realised_pnl_paise    BIGINT
  unrealised_pnl_paise  BIGINT
  charges_paid_paise    BIGINT
  nifty_close           NUMERIC       -- benchmark
  UNIQUE (user_id, snapshot_date)
)
```

### 9.3 Schema notes

- **`orders` and `trades` are separate.** One order can produce multiple trades (partial fills). Even if v1 always fills fully, model it correctly now — retrofitting is painful.
- **`positions.planned_sl_paise` is captured at entry, not at exit.** This is what lets you compute R-multiples and detect stop-loss-moving.
- **`order_modifications` exists solely to catch you cheating.** Moving a stop loss away from price is the most common destructive habit in retail trading. The table makes it measurable.
- **`journal_entries.locked_at`** enforces the pre-commitment rule. Once a position opens, the thesis field goes read-only.
- **`trades.quote_time`** records how stale the price was. Lets you later filter analytics to "trades where data was <2 min old."

---

## 10. Money representation — non-negotiable rules

**Never use floating point for money.** `0.1 + 0.2 !== 0.3` and in a system that computes seven layered percentage charges, the errors compound into visible wrongness.

### The rules

1. **Store all money as `BIGINT` in paise.** ₹1,234.56 → `123456`.
2. **Store all percentages as `NUMERIC`, in basis points** where possible. 0.03% → `3` bps.
3. **Do all arithmetic in integers.** Multiply by the rate, then divide with an explicit rounding step.
4. **Round once, at the end of each individual charge line.** Not at the end of the sum.
5. **Convert to rupees only at the display boundary.** `formatPaise(123456) → "₹1,234.56"`.
6. **Use `NUMERIC` (not `FLOAT`) in Postgres** for any ratio column.

```typescript
// The only money type in the codebase
type Paise = number & { readonly __brand: 'Paise' };

const bpsOf = (amount: Paise, bps: number): Paise =>
  Math.round(amount * bps / 10_000) as Paise;

const toRupees = (p: Paise): string =>
  (p / 100).toLocaleString('en-IN', { 
    style: 'currency', currency: 'INR' 
  });
```

Put this in `lib/money.ts` on day one, and add a lint rule banning raw arithmetic on anything named `*_paise`. Tell Claude Code about it in your `CLAUDE.md`.

---

## 11. Background jobs without background jobs

You asked whether stop-loss needs "extra workaround for background fetching." Here's the resolution.

### The naive approach (don't)

A worker polls prices every 30 seconds for every open SL order and triggers when breached. Problems: needs always-on compute (not free), hammers the data source, and — critically — **it's evaluated against 15-minute-delayed data, so it's wrong anyway.**

### The better approach: deferred candle reconstruction

Don't evaluate stop losses in real time at all. Evaluate them **from historical 1-minute candles, on demand.**

```
User opens app at 14:30
        ↓
For each open order with SL/TP:
  Fetch 1-min candles for that instrument
  from order.placed_at → now
        ↓
Walk candles forward in time:
  if candle.low  <= stoploss  → FILL at stoploss
  if candle.high >= target    → FILL at target
  (if both in same candle → conservative:
   assume SL hit first)
        ↓
Write trade with executed_at = candle timestamp
fill_method = 'candle_reconstruct'
```

**Why this is strictly better:**

| | Live polling | Candle reconstruction |
|---|---|---|
| Needs always-on compute | Yes | No |
| Costs money | Yes | No |
| Uses delayed data | Yes (wrong price) | No (uses actual OHLC) |
| Trigger timestamp accuracy | ±15 min | ±1 min |
| Catches gaps and wicks | No | Yes |
| Works if you close your laptop | Only if worker runs | Yes |

The only cost is that you don't get a *push notification* at the moment of trigger — you see it next time you open the app. For a practice tool, that's an acceptable trade. Arguably it's a feature: it stops you from watching the screen and interfering.

### What still needs a scheduler

| Job | Frequency | Why |
|---|---|---|
| Intraday auto square-off | Daily, 15:25 IST | Must happen even if you're not online |
| Daily equity snapshot | Daily, post-close | Builds your equity curve |
| Corporate action detection | Daily | Catch splits before they corrupt data |
| Instrument master refresh | Weekly | New listings, symbol changes |

### Scheduler options (free)

| Option | Notes |
|---|---|
| **GitHub Actions cron** | Free for public repos, generous for private. Hits a secured endpoint on your app. **Recommended** — independent of your host, versioned with your code. |
| Cloudflare Workers cron triggers | Generous free tier, very reliable |
| Vercel Cron | Available but hobby-tier frequency is limited — check current limits before depending on it |
| cron-job.org | Free external pinger, zero setup |

Implementation: a single `POST /api/cron/daily` endpoint guarded by a secret header, which runs all four jobs idempotently.

```yaml
# .github/workflows/daily-jobs.yml
on:
  schedule:
    - cron: '55 9 * * 1-5'   # 15:25 IST = 09:55 UTC, Mon-Fri
jobs:
  trigger:
    runs-on: ubuntu-latest
    steps:
      - run: |
          curl -f -X POST "${{ secrets.APP_URL }}/api/cron/daily" \
            -H "X-Cron-Secret: ${{ secrets.CRON_SECRET }}"
```

> Note: the job must itself check the holiday table and no-op on non-trading days. GitHub cron doesn't know about Diwali.

---

## 12. Hosting and deployment

### Recommended: Vercel + Neon

| Component | Provider | Free tier reality |
|---|---|---|
| App | Vercel Hobby | Generous for a single-user app. Bandwidth is the limit that bites. |
| Database | Neon Free | 0.5 GB storage, scale-to-zero compute |
| Cron | GitHub Actions | Effectively unlimited at your scale |
| Domain | Vercel subdomain, or a `.in` domain (~₹500/yr) | Optional |

Neon is <cite index="51-1">pre-wired into the Vercel Marketplace, injects connection strings automatically, and its pooled connection string handles serverless functions</cite>. That integration removes a real class of connection-pooling bugs.

### Alternatives if you outgrow or dislike it

| Stack | Trade-off |
|---|---|
| Render + Render Postgres | Simpler mental model, but <cite index="52-1">Render's free Postgres has 1 GB storage and the database expires 30 days after creation</cite> — disqualifying for a long-term trade record |
| Cloudflare Pages + D1 | Very generous free tier, but D1 is SQLite — fine, different ORM story |
| Railway | Good DX, free tier is a small credit allowance rather than a true free tier |
| Self-host on a VPS | ~₹300–500/month. Full control. Consider only if free tiers genuinely block you. |

### ⚠️ Backup strategy (do not skip)

Your trade history *is* the product. A free-tier database that gets suspended, corrupted, or deleted destroys months of work.

1. **Weekly automated `pg_dump` to a GitHub private repo.** Another GitHub Action. Your database is small; this is trivial.
2. **Monthly manual CSV export** to Google Drive. Human-readable, format-independent, survives everything.
3. **Never rely on a single free tier for irreplaceable data.**

<cite index="51-1">Neon and Supabase run real Postgres, so you can export with pg_dump at any time</cite> — use it.

---

# Part IV — Product

## 13. UI/UX specification

### Design language

Kite's aesthetic is: **dense, monochrome, information-first, no decoration.** Key characteristics to replicate:

- Tabular data everywhere, tight row heights (~32–36px)
- One accent colour for buy (blue), one for sell (red/orange)
- Green/red only for P&L numbers, never for chrome
- System/neutral greys for structure
- Minimal borders, rely on spacing and subtle background shifts
- Numbers right-aligned, tabular figures (`font-variant-numeric: tabular-nums`)
- No shadows, no gradients, no rounded-heavy cards

### Screen inventory

| # | Screen | Route | Priority |
|---|---|---|---|
| 1 | Login / Signup | `/login` | P0 |
| 2 | Dashboard (funds, positions summary, day P&L) | `/` | P0 |
| 3 | Watchlist + search | `/watchlist` | P0 |
| 4 | Trade window (floating/modal) | overlay | P0 |
| 5 | Orders (open, executed, cancelled) | `/orders` | P0 |
| 6 | Positions (intraday, open) | `/positions` | P0 |
| 7 | Holdings (delivery) | `/holdings` | P0 |
| 8 | Funds (add/withdraw virtual, ledger) | `/funds` | P0 |
| 9 | Analysis dashboard | `/analysis` | P1 |
| 10 | Journal | `/journal` | P1 |
| 11 | Settings → Charges | `/settings/charges` | P0 |
| 12 | Settings → General (theme, slippage) | `/settings` | P1 |
| 13 | Export | `/export` | P1 |

### The floating trade window — detailed spec

This is your most-used surface. Get it right.

```
┌──────────────────────────────────────────────────┐
│  ● BUY   ○ SELL          RELIANCE  NSE      ✕   │
│  ─────────────────────────────────────────────   │
│  LTP  ₹1,257.50   ▲ 0.42%                        │
│  ⓘ Delayed ~15 min · quoted 14:18:03             │
│  ─────────────────────────────────────────────   │
│  Product    [ CNC ]  [ MIS ]                     │
│  Type       [ MKT ]  [ LMT ]  [ SL ]             │
│                                                  │
│  Qty        [        50  ]   ⇅                   │
│  Price      [   1,257.50 ]   (disabled on MKT)   │
│                                                  │
│  ☑ Stop loss    [ 1,230.00 ]   -2.19%            │
│  ☑ Target       [ 1,310.00 ]   +4.18%            │
│                     Risk:Reward  1 : 1.91        │
│  ─────────────────────────────────────────────   │
│  Order value                       ₹ 62,875.00   │
│  Est. slippage (5 bps)             ₹     31.44   │
│  Charges                           ₹     19.87 ⌄ │
│    ├ Brokerage                     ₹      0.00   │
│    ├ STT (0.1%)                    ₹     62.88   │
│    ├ Exchange txn                  ₹      1.87   │
│    ├ SEBI fee                      ₹      0.06   │
│    ├ Stamp duty                    ₹      9.43   │
│    └ GST (18%)                     ₹      0.35   │
│  ─────────────────────────────────────────────   │
│  TOTAL DEBIT                       ₹ 62,926.31   │
│  Break-even price       ₹1,258.86  (+0.11%)      │
│  ─────────────────────────────────────────────   │
│  Thesis (required)                               │
│  [ Breakout above 1250 resistance on volume  ]   │
│  Setup  [breakout ▾]   Conviction  ●●●○○         │
│  Feeling [ calm ▾ ]                              │
│  ─────────────────────────────────────────────   │
│  Available: ₹1,20,450.00      [    BUY    ]      │
└──────────────────────────────────────────────────┘
```

**Design decisions embedded here:**

- Charges are **expanded by default the first 20 times**, then collapsible. You need to internalise them.
- **Break-even price is shown prominently.** This single number changes behaviour more than anything else.
- **Thesis is required and blocks submission.** Non-negotiable if you want the analytics to mean anything.
- **Risk:Reward computes live** from SL and target.
- **Quote age is visible** so you never forget the data is delayed.

### Theming

Use CSS custom properties + `class="dark"` on `<html>`, driven by `next-themes`. Three states: `light`, `dark`, `system`. Persist to `users.theme_preference` and to `localStorage` for instant paint (avoid the flash-of-wrong-theme).

```css
:root {
  --bg: 255 255 255;
  --fg: 17 17 17;
  --muted: 115 115 115;
  --border: 229 229 229;
  --buy: 66 116 255;
  --sell: 255 92 74;
  --profit: 6 148 85;
  --loss: 219 57 57;
}
.dark {
  --bg: 16 17 20;
  --fg: 235 235 235;
  --muted: 138 138 138;
  --border: 38 40 45;
  /* buy/sell/profit/loss get slightly desaturated variants */
}
```

---

## 14. PWA and responsive requirements

### PWA installability checklist

To get Chrome's "Install app" prompt you need:

1. **`manifest.json`** with `name`, `short_name`, `start_url`, `display: "standalone"`, `theme_color`, `background_color`, and icons at **192×192 and 512×512** (plus a maskable variant)
2. **Served over HTTPS** (Vercel gives you this)
3. **A registered service worker** with a `fetch` handler
4. Chrome additionally wants the site to be **engaged with** before prompting

```json
{
  "name": "TradeVector",
  "short_name": "TradeVector",
  "start_url": "/",
  "display": "standalone",
  "orientation": "any",
  "background_color": "#101114",
  "theme_color": "#101114",
  "icons": [
    { "src": "/icons/192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/maskable.png", "sizes": "512x512",
      "type": "image/png", "purpose": "maskable" }
  ]
}
```

Use `next-pwa` or `@serwist/next` to generate the service worker.

**Offline strategy:** cache the app shell. Do **not** cache prices — always network-first for quotes, and show a stale indicator if offline. Never let a cached price look live.

### Responsive breakpoints

| Breakpoint | Width | Layout |
|---|---|---|
| `xs` | 320–479 | Single column. Bottom tab bar. Trade window = full-screen sheet. |
| `sm` | 480–767 | Single column, roomier |
| `md` | 768–1023 | Two column: watchlist sidebar + content |
| `lg` | 1024–1439 | Three column: watchlist / content / order panel |
| `xl` | 1440+ | Three column, wider tables |

**Your split-screen requirement** means you must test at ~380px and ~600px widths on a desktop browser, not just in mobile emulation. Practical rule: **design mobile-first**, then add columns. A layout that works at 380px works everywhere.

Specific things that break in narrow split-screen:
- Wide data tables → use horizontal scroll with a sticky first column, or switch to card layout under `md`
- The floating trade window → becomes a bottom sheet under `md`
- Multi-column settings forms → single column under `md`

Use container queries (`@container`) where a component needs to respond to *its own* width rather than the viewport — critical for split-screen.

---

## 15. The analysis dashboard

This is where the project justifies itself. Your brief said "tells me my trading mindset, my accuracy, and other metrics." Here's what that decomposes into.

### 15.1 Accuracy & edge metrics

| Metric | Formula | What it tells you |
|---|---|---|
| **Win rate** | wins / total | Necessary but nearly useless alone |
| **Avg win / Avg loss** | mean(win ₹) / mean(loss ₹) | The other half of win rate |
| **Expectancy** | (WR × avgWin) − (LR × avgLoss) | **Your edge in ₹ per trade.** The number that matters. |
| **Expectancy in R** | mean(r_multiple) | Edge normalised for position size |
| **Profit factor** | gross profit / gross loss | >1.5 is decent, >2 is good |
| **Required win rate** | 1 / (1 + RR) | Given your avg R:R, what WR do you need to break even |
| **Max drawdown** | max peak-to-trough on equity curve | Your psychological stress test |
| **Max consecutive losses** | — | Tells you what streak to mentally prepare for |

**Segment every one of these by trade style** (intraday / swing / positional). You will almost certainly discover you're good at one and bad at another — that discovery alone is worth building this.

### 15.2 Cost metrics — your original motivation

| Metric | Why it matters |
|---|---|
| **Total charges paid** | The absolute number, visible at all times |
| **Charges as % of gross P&L** | If this is >30%, your strategy doesn't survive friction |
| **Charges as % of turnover** | Your true cost of doing business |
| **Break-even move required (avg)** | The hurdle every trade must clear |
| **Trades that were gross-profitable but net-negative** | **The killer chart.** These are the trades that fooled you. |
| **Charges by style** | Intraday will be brutal. Seeing the number changes behaviour. |
| **DP charges paid** | Your original discovery, quantified |

Build a chart: **gross P&L vs net P&L over time, on the same axes.** The gap between the two lines is your tuition to the system.

### 15.3 Behavioural / "mindset" metrics

These need the `journal_entries` and `order_modifications` tables. This is the part almost no simulator has.

| Metric | Computation | Diagnoses |
|---|---|---|
| **Disposition effect** | avg holding time of losers ÷ avg holding time of winners | >1.3 means you hold losers and cut winners — the classic retail killer |
| **Stop-loss adherence** | % of positions where SL was never widened | Moving your stop is how small losses become account-enders |
| **Revenge trading rate** | % of trades placed within 30 min of a loss, and their win rate vs baseline | Emotional re-entry |
| **Overtrading correlation** | trades-per-day vs that day's net P&L | Almost always negative. Seeing it is the cure. |
| **Position sizing consistency** | stddev of (position value / total equity) | High variance = you size by conviction, not by risk. Usually bad. |
| **Conviction calibration** | win rate bucketed by your 1–5 conviction rating | Are you actually able to tell a good setup from a bad one? |
| **Emotion vs outcome** | P&L grouped by `emotion_pre` | Quantifies "I lose money when I'm bored/FOMO" |
| **Time-of-day heatmap** | net P&L by 15-min bucket | The first and last 30 minutes are where most retail damage happens |
| **Day-of-week performance** | — | Surfaces patterns you can't see by feel |
| **Setup-tag performance** | expectancy by `setup_tag` | Tells you which of your setups actually works |
| **Plan adherence rate** | % of trades where exit reason matched the plan (SL/TP vs manual) | Discipline score |

### 15.4 Benchmark comparison

Track NIFTY 50 (`^NSEI`) close in `daily_snapshots`. Show:

- Your equity curve vs a "bought NIFTY on day 1" curve
- **Alpha:** your return minus benchmark return

If you can't beat buy-and-hold NIFTY after charges, that's the most valuable and most uncomfortable thing this app can tell you. Build it anyway.

### 15.5 The "one-number" summary

Put this at the top of the dashboard:

> **Net expectancy: ₹−142 per trade** across 87 trades
> You would have ₹12,354 more by holding NIFTY.

Blunt, honest, and the whole reason the project exists.

---

## 16. Export: CSV vs Excel

**Answer: CSV. It isn't close.**

| | CSV | XLSX |
|---|---|---|
| File size (1,000 trades) | ~150 KB | ~400 KB+ |
| Library needed | None (string building) | `exceljs` / `sheetjs` (~500 KB bundle) |
| Serverless cold-start cost | Zero | Meaningful |
| Google Sheets import | Native, instant | Native, but heavier |
| Human-readable / diff-able | Yes | No (zip of XML) |
| Formatting, multiple sheets | No | Yes |

You explicitly want to import into Google Sheets. CSV goes straight in via File → Import. Do that.

### Export design

Offer **multiple named CSVs**, not one giant file:

| File | Contents |
|---|---|
| `trades.csv` | One row per execution, with full charge breakdown columns |
| `positions.csv` | One row per closed position — entry, exit, R, net P&L, exit reason |
| `ledger.csv` | Every money movement |
| `journal.csv` | Thesis, tags, emotions, lessons |
| `daily_equity.csv` | Date, equity, benchmark — for charting in Sheets |

**CSV gotchas to handle:**
- Quote any field containing a comma, quote, or newline (your thesis text will)
- Use UTF-8 with BOM if you want Excel to render `₹` correctly (Sheets doesn't need it)
- Export dates as `YYYY-MM-DD HH:mm:ss` in IST, and include a separate ISO UTC column
- Export money in **rupees with 2 decimals** (not paise) — this file is for humans

Offer XLSX later, only if you find yourself wanting pivot-ready multi-sheet output.

---

# Part V — Execution

## 17. What you missed

Consolidated list of things not in your brief that will bite you. Ordered by severity.

### Critical — will corrupt your data

| # | Gap | Fix |
|---|---|---|
| 1 | **Data is delayed, not live** | §3. Adopt the hybrid model, label everything. |
| 2 | **Corporate actions** | §6. A split will silently destroy a position's P&L. |
| 3 | **Float arithmetic on money** | §10. Integers in paise, always. |
| 4 | **DP charge is per-scrip-per-day, not per-trade** | Day-level aggregation, not per-trade |
| 5 | **Timezone handling** | Store UTC, render IST, compute "trading day" in IST |
| 6 | **No backup strategy** | §12. Weekly `pg_dump` to a private repo. |

### High — will make results misleading

| # | Gap | Fix |
|---|---|---|
| 7 | **Fill at LTP is optimistic** | §5.3. Model slippage. |
| 8 | **No pre-trade thesis capture** | Without it, your "mindset analysis" has nothing to analyse |
| 9 | **Editable history** | Append-only ledger, server timestamps, no delete |
| 10 | **No benchmark comparison** | You can't know if your edge beats doing nothing |
| 11 | **Intraday auto square-off** | Real constraint, real penalty, real behavioural lesson |
| 12 | **Trading holidays** | ~14–16/year. Your cron will fire on Diwali. |
| 13 | **Intraday leverage (MIS)** | Kite gives it; your sizing practice won't transfer without it |

### Medium — will cause bugs or friction

| # | Gap | Fix |
|---|---|---|
| 14 | **Instrument master maintenance** | New listings, symbol changes, delistings. Weekly refresh job. |
| 15 | **Tick size rounding** | ₹0.05 for most NSE equity |
| 16 | **Circuit limits** | Stocks hit 5%/10%/20% bands and stop trading |
| 17 | **Liquidity check** | Buying 10,000 shares of a stock that trades 400/day |
| 18 | **T+1 settlement** | Sell proceeds not instantly redeployable in reality |
| 19 | **Dividends** | Real part of delivery returns; Yahoo exposes the data |
| 20 | **Rate limiting your data source** | Yahoo will throttle you. Cache aggressively, batch requests. |
| 21 | **Free-tier idle suspension** | Neon suspends compute; first request after idle is slow |
| 22 | **Cold-start latency** | Serverless + suspended DB = 2s first load. Add a loading state. |

### Also worth considering

| # | Item |
|---|---|
| 23 | **Security basics** — argon2id password hashing, rate-limit login, secrets in env vars not code, CSRF on mutations |
| 24 | **Legal disclaimer** — "simulated trading, not investment advice, data delayed, not affiliated with NSE/BSE/Zerodha" in the footer |
| 25 | **Don't use 'Zerodha' in your branding** — trademark. "Zerodha-style defaults" in settings copy is fine; a Kite-lookalike logo isn't. |
| 26 | **Accessibility** — keyboard navigation for the trade window (you'll want to place orders fast), focus management in the modal |
| 27 | **Error budget for the data source** — what does the UI show when Yahoo is down mid-session? |
| 28 | **Multi-user readiness** — your schema is already `user_id`-scoped, which is 90% of it. Add row-level checks in every query from day one; retrofitting is painful. |
| 29 | **Seed data for development** — you need fake trades to build the analytics dashboard against, before you have real ones |
| 30 | **A "reset account" function** — separate from deleting history. Archive the old run, start a new one, keep both comparable. |

---

## 18. Build roadmap

Each phase ends with something you can actually use. Do not start Phase N+1 until Phase N works.

### Phase 0 — Foundations (week 1)
- [ ] Repo, Next.js + TS + Tailwind + Drizzle scaffold
- [ ] `lib/money.ts` with the Paise type and helpers
- [ ] **The charge engine as a pure, standalone module**
- [ ] Unit tests: validate against the ₹82.72 reference case from §4.2 and 15+ other shapes
- [ ] Deploy an empty app to Vercel + Neon, confirm the pipeline works

> **Phase 0 ships a working brokerage calculator with no UI.** That's the right first milestone — it's the hardest correctness problem in the project and everything else depends on it.

### Phase 1 — Skeleton (weeks 2–3)
- [ ] Auth (Auth.js, credentials, single user)
- [ ] Schema migration for core tables
- [ ] Instrument master: seed NSE + BSE symbols
- [ ] Yahoo price fetch + `price_cache` with TTL
- [ ] Search, watchlist, LTP display
- [ ] Funds: add/withdraw, ledger

### Phase 2 — Trading (weeks 4–6)
- [ ] Trade window UI with live charge preview
- [ ] Market order placement, fill, position creation
- [ ] Positions and holdings screens
- [ ] Order history
- [ ] Manual exit, realised P&L with charges
- [ ] Journal capture at entry

### Phase 3 — Automation (weeks 7–8)
- [ ] Limit / SL / target via candle reconstruction (§11)
- [ ] Bracket orders
- [ ] Cron endpoint + GitHub Action
- [ ] Auto square-off at 15:25
- [ ] Daily snapshot job
- [ ] Holiday calendar

### Phase 4 — Intelligence (weeks 9–11)
- [ ] Analysis dashboard: edge metrics
- [ ] Cost metrics + the gross-vs-net chart
- [ ] Behavioural metrics
- [ ] Benchmark comparison
- [ ] CSV export

### Phase 5 — Polish (week 12+)
- [ ] PWA manifest + service worker
- [ ] Responsive pass at 380px and split-screen
- [ ] Theme switcher
- [ ] Corporate action detection + manual entry
- [ ] Settings: full charge profile editor
- [ ] Backup automation

### Realistic timing

Those are *working weeks*, not calendar weeks. With college, commute, defence prep, and gym, you have maybe 8–12 focused hours a week. **Plan for 5–6 months to Phase 4.** That's fine. Ship Phase 0 and 1 properly rather than rushing to a broken Phase 3.

---

## 19. Claude Code strategy for this project

You're on a Pro plan with a 5-hour rolling window and a weekly cap, shared across claude.ai, the CLI, and the extension. A project this size will hit limits if you work carelessly.

### Project-specific `CLAUDE.md`

Put this in the repo root immediately:

```markdown
# TradeVector

Stock market simulator for NSE/BSE equity. Cost-honest paper trading.

# Commands
- Dev:      npm run dev
- Test:     npm run test
- Typecheck: npm run typecheck
- Migrate:  npx drizzle-kit push

# NON-NEGOTIABLE RULES
- IMPORTANT: All money is BIGINT paise. Never float. Never Number for money.
  Use the Paise branded type from lib/money.ts.
- Ledger, orders, and trades tables are APPEND ONLY. Never write an UPDATE
  against them. Corrections are new reversal rows.
- All timestamps stored UTC, rendered IST. Trading-day logic uses IST.
- Charge calculations live in lib/charges/. Pure functions, no I/O.
  Every change needs a test against the reference cases in
  lib/charges/__tests__/reference-cases.ts

# Style
- TypeScript strict. No `any`.
- Server Actions over API routes unless an external caller needs it.
- Drizzle, not raw SQL, except in analytics queries.

# Gotchas
- DP charge is per scrip per DAY, not per trade.
- Yahoo prices are ~15 min delayed. Never present them as live.
- Stop losses are evaluated from historical candles, not live polling.
  See docs/architecture.md.
```

### Session-per-phase discipline

One Claude Code session per roadmap item, then `/clear`. Concretely:

| Do | Don't |
|---|---|
| "Build the charge engine module + tests" → `/clear` | Build the charge engine, then jump to the watchlist UI, then back |
| Plan mode for anything spanning >2 files | Plan mode for a typo fix |
| `/clear` after two failed corrections | Keep correcting in the same session |
| Commit before ending a session | Leave uncommitted work |

### Where to spend and where to save

| Spend generously | Be frugal |
|---|---|
| Charge engine correctness (hardest problem) | Boilerplate CRUD screens |
| Schema design (expensive to change later) | Tailwind class tweaking |
| Candle-reconstruction logic | Copy/text |
| Analytics SQL | Icon picking |

Use a lighter model for scaffolding and the heavier one for the two or three genuinely hard problems.

### The verification loop for this project

Your charge engine has a perfect verification signal: **Zerodha publishes a brokerage calculator.** Build a reference-case fixture file, and prompt like this:

```
Implement calculateCharges in lib/charges/engine.ts.
It must pass every case in lib/charges/__tests__/reference-cases.ts.
Run `npm run test` and iterate until all pass. Show me the test output.
```

That's the closed loop from the flight manual — Claude writes, tests, reads the result, fixes, repeats. You review evidence, not code.

### Guard against vibe-coding this one

A stock simulator you don't understand is worthless, because the whole point is that *you* learn the cost structure. Suggested rule for yourself:

> **Claude writes the code. I write the tests.**

If you author the reference cases by hand — computing the charges yourself, on paper, for 20 trade shapes — you will understand Indian trading costs better than 95% of retail traders. That understanding is the actual deliverable. The app is just where you store it.

---

## 20. Open decisions — resolve before Phase 1

Answer these, write the answers into this file, then start building.

| # | Decision | Options | Leaning |
|---|---|---|---|
| 1 | Data source | Yahoo (free, delayed) / broker API (real-time, needs account) | Yahoo for v1 |
| 2 | Intraday realism | Accept delay / hybrid candle reconstruction / drop intraday from v1 | Hybrid |
| 3 | MIS leverage | None / global multiplier / per-scrip table | Global 5x |
| 4 | Slippage model | None / fixed bps / liquidity-tiered | Fixed 5 bps |
| 5 | T+1 settlement | Ignore / simulate with toggle | Ignore v1 |
| 6 | ORM | Drizzle / Prisma | Drizzle |
| 7 | Auth | Auth.js / Clerk free tier / Supabase Auth | Auth.js |
| 8 | DB | Neon / Supabase | Neon |
| 9 | Charts | None / Recharts sparklines later | None v1 |
| 10 | Journal required at entry | Required / optional | **Required** |
| 11 | Multi-user | Design for it now / single-user only | Design for it (cheap now) |
| 12 | Domain name | Vercel subdomain / buy a domain | Subdomain v1 |
| 13 | Repo visibility | Public / private | Private until Phase 4 |

---

## Appendix A — Reference test cases for the charge engine

Build these into `lib/charges/__tests__/reference-cases.ts` **by hand**, verifying each against Zerodha's public calculator before writing any implementation.

| # | Scenario | Expected total |
|---|---|---|
| 1 | Intraday buy ₹1,00,000, NSE | ≈ ₹30.25 |
| 2 | Intraday round trip, 100 sh @ ₹1,000 → ₹1,010 | ≈ ₹82.72 |
| 3 | Delivery buy ₹1,00,000 | compute |
| 4 | Delivery sell ₹1,00,000, DP on | compute |
| 5 | Delivery sell ₹1,00,000, DP off | #4 minus ₹15.34 |
| 6 | Two delivery sells of same scrip, same day | DP charged **once** |
| 7 | Two delivery sells, different scrips, same day | DP charged **twice** |
| 8 | Intraday buy ₹5,000 (brokerage cap doesn't bind) | brokerage = ₹1.50, not ₹20 |
| 9 | Intraday buy ₹10,00,000 (cap binds) | brokerage = ₹20 |
| 10 | BSE vs NSE transaction charge difference | differs |
| 11 | Zero-quantity order | rejects |
| 12 | Order exceeding available funds | rejects |

Cases 6 and 7 are the ones that will expose a naive per-trade DP implementation.

---

## Appendix B — Useful references

- Zerodha's published charges and brokerage calculator (zerodha.com/charges) — your source of truth for defaults
- NSE trading holiday list — published annually, seed your `market_holidays` table from it
- Yahoo Finance symbol convention: `SYMBOL.NS` (NSE), `SYMBOL.BO` (BSE)
- <cite index="42-1">Note that some smaller-cap and SME-segment stocks are listed exclusively on BSE, so full coverage of all 5,300+ listed Indian companies needs BSE data, not just NSE</cite>

---

*This is a living document. Revise it as decisions get made and assumptions get disproven. Version it in git alongside the code.*
