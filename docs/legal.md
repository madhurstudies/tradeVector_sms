# Legal posture

An engineering note, not legal advice. It records what TradeVector does with
other people's data and names, why each use is defensible for a **personal,
non-commercial, single-user** tool, and the three things that would change
the answer. If any of those three ever happen, get advice before shipping.

## What TradeVector is, legally

- A paper-trading notebook for one person. No real money moves, no order
  reaches an exchange or a broker. It is not a stockbroker, an investment
  adviser, a research analyst, a game, or a contest.
- No prizes, leaderboards, subscriptions, ads, or payments.
- Not affiliated with Zerodha, NSE, BSE, Yahoo, or anyone else. Every page
  says so in the footer (`components/disclaimer.tsx`).

## Data and names we use, and the terms we work under

| Source | What we take | How often | Terms we rely on | Controls in code |
|---|---|---|---|---|
| **Yahoo Finance** (`query1.finance.yahoo.com/v8/finance/chart`) | delayed quotes for NSE/BSE symbols | on demand while a page is open and the market is open; cached | Yahoo's site terms allow personal, non-commercial use; the endpoint is the one its own pages call. Yahoo licenses exchange data itself, which is why Charter §3 prefers it over exchange endpoints. Not an official API — it may change or rate-limit without notice | All access through `QuoteProvider` (`lib/market/provider.ts`); every price carries its quote time and a "delayed" badge; never polled with the tab hidden or the market closed; `price_cache` rows pruned after 30 days; no candles or quotes redistributed |
| **NSE archives** (`nsearchives.nseindia.com/content/equities/EQUITY_L.csv`) | the equity instrument master: symbol, name, ISIN, series | weekly job | NSE's public download for the public; NSE retains rights over its data. Not the `nseindia.com` application endpoints, which are bot-protected and off-limits (Charter §3) | Fetched by a job, stored as reference data, shown only to the account holder; never re-published |
| **BSE** (`api.bseindia.com` scrip list) | scrip code, id, ISIN, group | weekly job | same posture as NSE | same |
| **Zerodha** public pages: `zerodha.com/charges`, `zerodha.com/static/js/brokerage.js`, `zerodha.com/marketintel/holiday-calendar` | the **facts** on them: rates, rounding rules, holiday dates | once a week (`rates-watch`), read-only | Charge rates and exchange holidays are regulatory facts, not creative work — facts are not copyrightable. We read the calculator's script to learn its rounding, then wrote our own implementation in `lib/charges/engine.ts`; none of Zerodha's code is in this repository (the read-through lives in `reference/*.md` as prose). Identifying user agent; no login; no bulk crawl | "Zerodha defaults" names a rate set descriptively; no Zerodha logo, colours-as-brand, or claim of endorsement; footer disclaimer |
| **Exchange holiday calendar** | dates | weekly | facts | `lib/market/holidays-2026.ts` is ours, checked against the page, never copied wholesale |
| **Your own contract notes, ledgers, screenshots** | nothing leaves your machine | — | your documents | `reference/` is gitignored except the `*.md` notes; redaction guidance in `docs/reference-materials.md` |

## The SEBI context, plainly

In 2024 SEBI directed exchanges and depositories to stop sharing **real-time**
price data with third parties that use it for virtual trading, fantasy games
or contests, especially where money or prizes are involved; data for investor
education may be shared only with a lag. TradeVector is outside that on every
count that matters: delayed data from Yahoo (not a feed from the exchange),
one user measuring their own decisions, nothing to win, nobody to sign up.
Keeping it that way is the whole compliance strategy.

## The three things that would change the posture

1. **Public sign-up.** Charter §3: "don't make the app publicly signup-able
   while serving exchange data." Enforced: in production, registration is
   **closed** unless `SIGNUP_INVITE_CODE` is set, and then only to someone
   who has the code (`lib/env.ts` → `signupPolicy()`, checked in the server
   action, not just the page). A handful of invited friends is still private
   use; a sign-up link on a public site is not.
2. **Money.** Subscriptions, ads, prizes, sponsorship — any of them makes it
   a commercial service, and every "personal, non-commercial" term above
   stops applying. Vercel's Hobby plan also forbids commercial use.
3. **Real-time data.** A broker API (Kite Connect, Breeze) brings that
   broker's API agreement, SEBI's static-IP rule for API trading, and the
   2024 circular's line on real-time data. Delayed Yahoo data is the v0.1
   decision (`docs/DECISIONS.md`) and the reason none of that applies.

## Rates change; nothing changes itself

Charge rates and holidays are hard-coded defaults (`lib/charges/defaults.ts`,
`lib/market/holidays-2026.ts`) because every trade snapshots the rates it was
charged under (Charter §4.3 rule 1). A rate that updated itself would make
tomorrow's charges differ from today's with nobody having decided that. So:

- `.github/workflows/rates-watch.yml` runs `scripts/jobs/rates-watch.ts`
  every Monday. It reads the three Zerodha pages and **fails the workflow**
  (GitHub emails you) if any published figure or holiday differs from ours.
  Nothing is written.
- On a failure: read the page, change the default in `lib/charges/defaults.ts`
  and the matching column default in `lib/db/schema.ts` (migration), bump
  `profileVersion`, update `reference-cases.ts` from the calculator, run
  `npm run verify:full`. Existing users' active profiles keep their numbers
  until they accept the new version in Settings (Week 4) — that is the
  snapshot rule working, not a bug.
- Holidays: `syncHolidays()` copies the file into the database on every seed
  and every weekly housekeeping run; the watch tells you when the file is
  stale.

## Things we deliberately do not do

- Scrape `nseindia.com` application endpoints (cookie/bot-protected).
- Store or serve tick data, order-book depth, or anything real-time.
- Show a price without its timestamp and the delayed badge.
- Let anyone else's data into the database: one account, or invited ones.
- Put a broker's logo anywhere, or describe the tool as "Zerodha's".
