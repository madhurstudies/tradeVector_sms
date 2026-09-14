# TradeVector — 30-Day Sprint Plan

**Window:** Monday 14 September → Monday 13 October 2026
**Target:** v0.1 deployed, logging real trades, generating real data
**Addendum to the Project Charter v0.1**

---

## 1. The arithmetic

| | |
|---|---|
| Calendar days | 30 |
| Weekdays | 22 |
| Weekend days | 8 |
| Realistic budget | 2 hrs weekday, 5 hrs weekend |
| Gross hours | ~84 |
| **After 20% slippage** (sick day, surprise assignment, flat day) | **~67 hours** |

The full charter is 250–350 hours of work. **You can build about 20% of it.**

That sounds like bad news. It isn't, for one reason:

> **The analytics you actually want need months of trades before they mean anything.** A win rate over 8 trades is noise. Expectancy over 12 trades is noise. Disposition effect over 20 trades is noise.
>
> So the highest-value thing you can ship on day 30 is not a dashboard. It's a **trade recorder that captures everything and analyses almost nothing.**

Build the capture layer in month one. Trade on it for two months while you build the analysis layer against data that already exists. By the time the dashboard is done it has 60+ real trades to chew on instead of an empty state.

This isn't a compromise. It's the correct build order, and the one-month constraint forced you into it.

---

## 2. Scope for v0.1

### ✅ In

| # | Feature | Why it survives the cut |
|---|---|---|
| 1 | **Charge engine, fully correct** | The entire reason the project exists |
| 2 | Auth (single user, email+password) | Gate for your data |
| 3 | Instrument search (NSE + BSE) | Can't trade what you can't find |
| 4 | LTP fetch + cache, delayed badge | The price feed |
| 5 | Watchlist (one list, add/remove) | Daily driver |
| 6 | **Market order: buy / sell, CNC / MIS** | The core action |
| 7 | Positions + Holdings views | See what you own |
| 8 | Manual close → realised P&L net of charges | The core outcome |
| 9 | Funds: add / withdraw + ledger | Capital tracking |
| 10 | **Journal capture at entry (thesis, SL, target, emotion, conviction)** | **Cannot be recreated later. Highest-value column in the DB.** |
| 11 | Trade history table | The record |
| 12 | CSV export (trades + positions) | Escape hatch, Sheets analysis |
| 13 | Settings → charge profile + DP toggle | Your stated requirement |
| 14 | Dark / light theme | Cheap, you'll use it nightly |
| 15 | Responsive down to 380px | You'll trade from your phone |
| 16 | PWA installable | ~2 hours, high perceived value |
| 17 | Deployed on Vercel + Neon | It's not real until it's live |

### ❌ Deferred to month 2+

| Feature | Hours saved | Why it's safe to defer |
|---|---|---|
| **Automated SL/TP + candle reconstruction** | ~20 | Biggest single time sink. You record planned SL/target as *metadata* and close manually — the R-multiple data is preserved either way. |
| Limit orders, bracket orders | ~8 | Market orders cover 90% of your practice |
| Full analytics dashboard | ~25 | Needs months of data to be meaningful |
| Behavioural metrics | ~12 | Same — but you're *capturing* the inputs from day one |
| Benchmark vs NIFTY | ~5 | Needs an equity curve, needs time |
| Corporate actions handling | ~10 | Add a manual note field; handle properly before your first split |
| Auto square-off job | ~6 | Manual close for now; you're watching anyway |
| GitHub Actions cron | ~5 | Nothing needs scheduling yet |
| `ReplayProvider` + `ScaledClock` | ~8 | `FixtureProvider` is enough for month 1 |
| Playwright E2E | ~10 | Unit + integration only |
| Dev toolbar (full) | ~5 | Env vars are enough |
| Multi-user polish | ~6 | Schema is already user-scoped; that's the 90% |

**Total deferred: ~120 hours.** That's the difference between shipping and not.

### The one rule that makes deferral safe

> **Build the full schema now, even for features you're not building.**

Adding a nullable column to an empty table is free. Adding one to a table with 200 real trades means a migration, a backfill decision, and risk to irreplaceable data. So create `planned_sl_paise`, `r_multiple`, `emotion_pre`, `setup_tag`, `conviction` — and just don't compute against them yet.

Cost: 30 minutes. Saves: a month of pain.

---

## 3. Week-by-week

### Week 1 · Sept 14–20 — Foundations (~18 hrs)
> **Milestone: a correct brokerage calculator with no UI.**

The hardest correctness problem in the project, solved first, in isolation, with tests. If week 1 slips, everything slips — so this week gets your best hours.

### Week 2 · Sept 21–27 — Data & identity (~18 hrs)
> **Milestone: log in, search RELIANCE, see its price, add to watchlist.**

### Week 3 · Sept 28–Oct 4 — Trading core (~20 hrs)
> **Milestone: place an order, see the position, close it, see net P&L.**

This is the week the project becomes real. Protect it — no schema experiments, no refactors.

### Week 4 · Oct 5–11 — Record & ship (~14 hrs)
> **Milestone: history, export, theme, mobile, deployed.**

### Buffer · Oct 12–13 — Launch (~6 hrs)
> **Milestone: first real trade logged in production.**

Two days of buffer is not optional. Something will break in deployment. Something always does.

---

## 4. Day-by-day

Weekday blocks are ~2 hrs. Weekend blocks ~5 hrs. Adjust the days, not the sequence.

### Week 1 — Foundations

| Day | Date | Task | Hrs |
|---|---|---|---|
| Mon | Sep 14 | Repo init. Next.js + TS + Tailwind + Drizzle. Push to GitHub. Deploy an empty page to Vercel. **Prove the pipeline end to end tonight.** | 2 |
| Tue | Sep 15 | `lib/money.ts` — Paise branded type, `bpsOf`, `toRupees`. Tests. ESLint rule banning raw money arithmetic. | 2 |
| Wed | Sep 16 | **Write the charge reference cases by hand.** All 12 from Appendix A, computed on paper, verified against Zerodha's calculator. No code. | 2 |
| Thu | Sep 17 | Charge engine implementation. Claude Code iterates against your cases until green. | 2 |
| Fri | Sep 18 | Rest day. Defence prep, gym, sleep. | 0 |
| Sat | Sep 19 | Full schema in Drizzle — all tables from charter §9, including deferred columns. Neon project + `dev` branch. Migrations run. | 5 |
| Sun | Sep 20 | `Clock` + `MarketClock` + holiday seed. `QuoteProvider` interface + `FixtureProvider`. `npm run verify` working. | 5 |

**Gate:** `npm run verify` passes. Charge engine returns ₹82.72 for the reference round trip. If not, spend Monday finishing it — do not move on.

### Week 2 — Data & identity

| Day | Date | Task | Hrs |
|---|---|---|---|
| Mon | Sep 21 | Auth.js credentials setup. Register + login pages. argon2id hashing. | 2 |
| Tue | Sep 22 | Dev auto-login (`TV_DEV_USER`), `lib/env.ts` production guards, dev banner. | 2 |
| Wed | Sep 23 | Instrument master: source NSE + BSE symbol list, seed script, `instruments` table populated. | 2 |
| Thu | Sep 24 | `YahooProvider` implementation + `price_cache` with TTL. | 2 |
| Fri | Sep 25 | Rest day. | 0 |
| Sat | Sep 26 | App shell: layout, nav, dark/light theme (`next-themes`), base components. Search UI with fuzzy match. | 5 |
| Sun | Sep 27 | Watchlist: add, remove, reorder. LTP rendering with delayed badge and quote timestamp. Funds page: add/withdraw + ledger. | 5 |

**Gate:** you can log in, search a stock, see a price, add it to a watchlist, and add ₹5,00,000 of virtual funds.

### Week 3 — Trading core

| Day | Date | Task | Hrs |
|---|---|---|---|
| Mon | Sep 28 | Trade window UI — layout, buy/sell toggle, qty, product selector. | 2 |
| Tue | Sep 29 | Live charge preview inside the trade window. Break-even price display. | 2 |
| Wed | Sep 30 | Journal fields in the trade window: thesis (required), setup tag, conviction, emotion, planned SL, planned target. | 2 |
| Thu | Oct 1 | Order placement server action. **Atomic transaction**: debit funds → create order → create trade → create position → write ledger. Integration test for atomicity. | 2 |
| Fri | Oct 2 | Rest day. | 0 |
| Sat | Oct 3 | Positions view (MIS) + Holdings view (CNC). Live unrealised P&L. Close-position flow. | 5 |
| Sun | Oct 4 | Exit path: realised P&L net of charges, DP charge day-aggregation, position closes, ledger balances. Integration tests. | 5 |

**Gate:** you can place a buy, see it in holdings, close it, and the net P&L matches a hand calculation. **This is the project working.**

### Week 4 — Record & ship

| Day | Date | Task | Hrs |
|---|---|---|---|
| Mon | Oct 5 | Trade history table: filters by date, symbol, product. Charge breakdown expandable per row. | 2 |
| Tue | Oct 6 | CSV export: `trades.csv`, `positions.csv`, `ledger.csv`, `journal.csv`. | 2 |
| Wed | Oct 7 | Settings → charge profile editor. DP toggle. Slippage setting. | 2 |
| Thu | Oct 8 | **Five headline numbers only**: total net P&L, total charges paid, charges as % of gross, win rate, trade count. One page. No charts. | 2 |
| Fri | Oct 9 | Rest day. | 0 |
| Sat | Oct 10 | Responsive pass: 380px, split-screen 600px, tablet. Trade window → bottom sheet on mobile. | 5 |
| Sun | Oct 11 | PWA: manifest, icons, service worker. Empty states. Error states. Loading states. | 5 |

### Buffer — Launch

| Day | Date | Task | Hrs |
|---|---|---|---|
| Mon | Oct 12 | Deploy to production. Neon `main` branch. Env vars. Smoke test every path. Fix what breaks. | 3 |
| Tue | Oct 13 | Create your real account. Add real virtual funds. **Log your first trade.** Set up `pg_dump` backup. | 3 |

---

## 5. Daily rhythm

Your constraint isn't the code, it's the calendar. College ends 16:30, home ~17:30.

```
17:30  Home. Eat something that isn't junk.
18:00  Gym (4 days/week, under 60 min — your existing split)
19:15  Shower, food
19:45  ── DEFENCE PREP: 30 min, non-negotiable ──
        PYQs or lectures. Minimum 5 questions. Keep the streak.
20:15  ── TRADEVECTOR BLOCK: 2 hrs ──
        One task from the plan. Phone in another room.
22:15  Stop. Commit whatever state you're in.
22:30  Coursework / wind down
23:30  Sleep
```

**Weekend blocks:** two 2.5-hour sessions with a real break between, not one 5-hour grind. Your output in hour five is worth a third of hour one.

### Rules for the block

1. **One task per session.** Open the plan, pick the row, close the plan.
2. **Commit before you stop**, even if broken. `git commit -m "wip: charge engine, DP aggregation not done"`.
3. **End with a note for tomorrow-you.** One line in `NOTES.md`: *"next: DP day-aggregation, see lib/charges/dp.ts TODO"*. Costs 20 seconds, saves 15 minutes of re-orientation.
4. **The Friday rest day is part of the plan**, not a failure. Four weeks of 7-day grinding ends in week 3 collapse.

---

## 6. If you fall behind

You will, somewhere. Triage in this order — cut from the bottom.

| Priority | Feature | Cut? |
|---|---|---|
| 1 | Charge engine correctness | **Never.** Without it there's no project. |
| 2 | Order placement → position → close → net P&L | **Never.** This is the loop. |
| 3 | Journal capture at entry | **Never.** Cannot be backfilled. |
| 4 | Auth + funds | Never — but "auth" can be one hardcoded user |
| 5 | CSV export | Keep — it's your safety net if the app dies |
| 6 | Trade history UI | Degrade to a plain unstyled table |
| 7 | Watchlist | Degrade to search-every-time |
| 8 | Settings UI | Cut — edit the charge profile directly in the DB |
| 9 | Five headline numbers | Cut — compute in Google Sheets from the CSV |
| 10 | PWA | Cut |
| 11 | Responsive polish | Cut — desktop only for v0.1 |
| 12 | Theme switcher | Cut — pick dark, hardcode it |

**The floor:** ugly, desktop-only, one hardcoded user, one page, correct charges, working trade loop, CSV export. That's still a successful month, because it starts generating the data.

### Scope creep tripwires

If you catch yourself doing any of these, stop:

- Rebuilding a component because it "isn't quite Kite enough"
- Adding charts "since it's only a small library"
- Refactoring working code
- Building limit orders because market orders felt incomplete
- Perfecting the analytics page

Write the idea in `BACKLOG.md` and move on. Month two exists.

---

## 7. Definition of done

v0.1 ships when all of these are true:

- [ ] Deployed at a public URL over HTTPS
- [ ] I can log in from my phone
- [ ] I can search any NSE or BSE stock and see its LTP with a delayed-data badge
- [ ] I can add virtual funds
- [ ] I can place a buy order and the charge preview matches my hand calculation
- [ ] I am required to write a thesis before the order goes through
- [ ] The position appears in holdings or positions
- [ ] I can close it and the net P&L is correct to the paisa, DP included
- [ ] The trade appears in history with a full charge breakdown
- [ ] I can export a CSV that opens cleanly in Google Sheets
- [ ] `npm run verify` passes
- [ ] A `pg_dump` backup has run at least once

Twelve checkboxes. Nothing about charts, analytics, or automation.

---

## 8. Protecting the rest of your life

Your own priority order puts SSB first and tech as the backup. A sprint that torches the primary track to ship a backup-track project is a bad trade, however good the project is.

Hard limits for these 30 days:

| Commitment | Floor | Notes |
|---|---|---|
| **Defence prep** | 30 min daily, minimum 5 PYQs | The streak matters more than the volume. Never zero. |
| **Gym** | 3 sessions/week minimum | Drop from 4 to 3 if needed. Use the right-shift protocol. |
| **Sleep** | 7 hours | Below this your code gets worse *and* your prep retention collapses |
| **CGPA** | Assignments submitted on time | A dropped grade costs you more than a delayed launch |

**If mid-semester exams land in this window, the sprint moves — the exams don't.** Check your academic calendar tonight, before you commit to the 13 October date. Shifting the target to 20 or 27 October costs you nothing; a dropped internal costs you for six semesters.

---

## 9. Claude Code across the month

Usage discipline matters at this pace. Pro's weekly cap will bite around week 3 if you're careless.

| Week | Expected load | Notes |
|---|---|---|
| 1 | Heavy | Charge engine iteration is worth the spend |
| 2 | Medium | Boilerplate — use the lighter model |
| 3 | Heavy | Transactional order logic is the hard part |
| 4 | Light | UI polish, mostly you |

### Per-session pattern

```
1. Open the plan, pick today's row
2. Plan mode if it touches >2 files
3. One prompt with the full task + the verification command
4. Let Claude iterate on `npm run verify`
5. Review the diff, commit
6. /clear
```

### Prompt template for this project

```
Task: <today's row from the sprint plan>
Spec: docs/charter.md §<n>

Constraints from CLAUDE.md apply — paise integers, append-only tables,
Clock injection, QuoteProvider interface.

Write tests first in <path>. Then implement.
Run `npm run verify` and iterate until green. Show me the output.
```

### Save your usage

- `/clear` between every plan row
- `/compact` rather than letting a session sprawl
- Batch related asks: *"build the positions view and the holdings view, they share a table component"*
- Don't ask Claude to explain things you can read — read the charter
- Check `/usage` every Sunday. If you're past 60% by Wednesday, do UI work manually.

---

## 10. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **Mid-sem exams in window** | Medium | High | Check the calendar tonight. Move the date, not the exams. |
| Yahoo API breaks or blocks | Low-Medium | High | `QuoteProvider` interface from day one means a one-file swap |
| Charge engine takes longer than a week | Medium | High | It's the top priority — let week 2 absorb the slip |
| Neon / Vercel free-tier surprise | Low | Medium | Both fail by pausing, not billing |
| Scope creep | **High** | High | `BACKLOG.md`, and re-read §6 every Sunday |
| Burnout in week 3 | Medium | High | Friday rest days, 7 hrs sleep, 3 gym sessions minimum |
| Claude Pro weekly cap | Medium | Medium | Session discipline; Sunday `/usage` check |

---

## 11. What day 31 looks like

On 14 October you will have:

- A live, private, installable web app you built
- A charge engine that is more accurate than most published calculators
- Your first few real trades logged with theses attached
- A schema ready for the analytics you'll build in November
- A portfolio project with a genuinely interesting story for internship interviews

What you won't have: automated stop losses, a dashboard, charts, or corporate action handling.

That's the right trade. **Month one buys you a data collector. Months two and three turn it into a mirror.**

---

*Print the day-by-day table. Tick rows. Don't reopen the charter mid-week.*
