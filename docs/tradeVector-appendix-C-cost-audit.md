# TradeVector — Appendix C: Zero-Cost Audit

**Addendum to the Project Charter v0.1**
Verified September 2026. Free-tier terms change often — re-check before you architect around any number here.

---

## C.1 Verdict

**Running cost: ₹0/month, indefinitely.** Nothing in the recommended stack requires a card, a trial, or an expiring credit.

But two clauses in that stack were stated too casually in the main document. One is a licensing boundary you'll eventually bump into; the other is a **hard technical limit that breaks the cron architecture in §11 as written.** Both are addressed below.

---

## C.2 Line-item audit

### Permanently free — open source, no tier to outgrow

| Component | Licence | Cost ceiling |
|---|---|---|
| Next.js | MIT | None |
| TypeScript | Apache 2.0 | None |
| Tailwind CSS | MIT | None |
| shadcn/ui | MIT (you own the code) | None |
| Drizzle ORM | Apache 2.0 | None |
| Auth.js | ISC | None |
| Zod | MIT | None |
| Vitest | MIT | None |
| TanStack Query | MIT | None |
| Zustand | MIT | None |
| `next-pwa` / Serwist | MIT | None |

These cannot become paid. They run on your machine and on whatever host you choose. This is roughly 80% of the stack and it is unconditionally free.

### Free-tier services — free, with terms

| Service | Role | Free terms (verified Sept 2026) | Risk |
|---|---|---|---|
| **Vercel Hobby** | App hosting | ~100 GB data transfer, 1M edge requests, 1M function invocations, 6,000 build minutes/month. No card. No time limit. | ⚠️ Two clauses — see C.3, C.4 |
| **Neon Free** | Postgres | 0.5 GB storage, scale-to-zero compute | Low — your data is tiny |
| **GitHub Actions** | Cron + backups | 2,000 minutes/month on private repos; effectively unlimited on public | ⚠️ Two gotchas — see C.5 |
| **Yahoo Finance** | Market data | No key, no cost, no quota published | Medium — unofficial, can break |
| **Vercel subdomain** | `tradevector.vercel.app` | Free | None |

### Costs you may not have counted

| Item | Cost | Avoidable? |
|---|---|---|
| Custom domain (`.in`) | ~₹500–900/year | Yes — use the free subdomain |
| Claude Pro | Already paying | — |
| Your electricity + internet | Already paying | — |
| **Everything else** | **₹0** | — |

---

## C.3 Clause 1 — Vercel Hobby is non-commercial only

(cite index="62-1">Vercel's own documentation states that the Hobby plan restricts users to non-commercial, personal use only.</cite> The definition is broader than most people assume: (cite index="68-1">Vercel defines commercial broadly — any deployment used for the financial gain of anyone involved in building it, including a paid freelancer or consultant.</cite>

### What this means for you specifically

| Scenario | Allowed on Hobby? |
|---|---|
| You use TradeVector to practise trading | ✅ Yes |
| You show it in an internship interview | ✅ Yes |
| You put it on your resume / GitHub | ✅ Yes |
| Your friends sign up and use it free | ✅ Yes |
| You add a "₹99/month Pro plan" | ❌ No |
| You put ads on it | ❌ No |
| You build it as paid client work | ❌ No |

Your stated plan — personal practice tool, maybe a few free users later — is **fully compliant**. You'd only be in violation the day you try to monetise it, and at that point you'd have revenue to pay the $20/month with.

One thing to note about how the free tier fails: (cite index="68-1">Hobby has no overage billing — you cannot pay your way past a cap, and when you exceed a limit the feature pauses, in most cases staying paused until 30 days have passed.</cite> That's actually the *good* failure mode for you. No surprise bill, ever. You get a paused site instead, which for a personal tool is an inconvenience rather than a disaster.

---

## C.4 Clause 2 — the 10-second function timeout ⚠️

**This is the one that actually matters.** (cite index="69-1">Serverless functions time out after 10 seconds on Hobby, versus 60 seconds on Pro.</cite>

### Why this breaks §11 as written

The charter proposes a `POST /api/cron/daily` endpoint that runs four jobs: candle reconstruction for all open SL/TP orders, auto square-off, daily snapshots, and corporate-action detection.

Candle reconstruction alone means: for each open order, fetch a 1-minute candle series from Yahoo, then walk it. With 10 open orders and network latency on each fetch, **you will exceed 10 seconds.** The function dies mid-run, some orders get processed and some don't, and — worse — if the job isn't idempotent you end up with partial state.

### Fix A — do the work in the GitHub Action, not in a Vercel function

This is the clean solution and it's better than what I originally proposed.

A GitHub Actions runner is a full Ubuntu VM with **no 10-second limit** (jobs can run up to 6 hours). So instead of the Action *pinging* your app, let the Action *be* the worker:

```
BEFORE (breaks):
  GitHub Action → curl POST /api/cron/daily
                       → Vercel function does all work
                       → ⏱ dies at 10s

AFTER (works):
  GitHub Action → runs a Node script in the repo
                  → connects directly to Neon
                  → fetches candles, reconstructs fills,
                    squares off, snapshots
                  → no timeout, no Vercel involved
```

```yaml
# .github/workflows/daily-jobs.yml
name: Daily market jobs
on:
  schedule:
    - cron: '55 9 * * 1-5'     # 15:25 IST
  workflow_dispatch:            # manual trigger for testing
jobs:
  run:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - run: npx tsx scripts/jobs/daily.ts
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
```

Benefits beyond dodging the timeout:
- The job code lives in your repo and is version-controlled with the schema
- You can run it locally with the same command for debugging
- `workflow_dispatch` gives you a manual "run now" button
- Logs are retained in the Actions tab
- Zero Vercel function invocations consumed

### Fix B — keep analytics off the critical path

Your analysis dashboard has heavy aggregations (expectancy, drawdown, behavioural metrics across every trade). A slow query plus a cold Neon compute could approach 10 seconds on first load.

**Don't compute analytics on request.** Have the nightly job write into a `analytics_cache` table (or Postgres materialised views), and have the dashboard do a simple `SELECT`. Fast, cheap, and it survives the timeout entirely.

```sql
analytics_cache (
  user_id         UUID PK
  computed_at     TIMESTAMPTZ
  payload         JSONB      -- all dashboard metrics, precomputed
)
```

### Fix C — make everything idempotent regardless

Every job must be safe to run twice. Use `ON CONFLICT DO NOTHING` on snapshots, check `status` before processing an order, and record a `job_runs` table so a re-run knows what it already did. This is good practice anyway; with free-tier timeouts it's mandatory.

---

## C.5 GitHub Actions gotchas

Two things that will silently break your cron:

1. **Scheduled workflows on public repos are disabled after 60 days of repository inactivity.** GitHub emails you first, but if you don't push for two months your jobs stop. Mitigations: keep the repo private (private repos aren't affected the same way but consume your 2,000 free minutes), or just commit something monthly.

2. **`schedule` triggers are best-effort, not guaranteed.** GitHub delays or drops scheduled runs during peak load — delays of 10–30 minutes are common. For your 15:25 auto-square-off this matters: don't square off "at the time the job runs," square off **at the price of the 15:20 candle**, looked up from history. Decouple *when the job runs* from *what price it uses*. Same principle as the candle-reconstruction design.

Your usage: four short jobs a day, a few seconds each, ~3 minutes/month total. Nowhere near the 2,000-minute private-repo allowance.

---

## C.6 Alternative all-free stacks

If the Vercel clauses bother you, here are the genuine alternatives, honestly compared.

### Option 2 — Cloudflare Pages + Workers + D1

| | |
|---|---|
| **Commercial use** | ✅ **Allowed on free tier** — no non-commercial clause |
| Requests | (cite index="73-1">100K requests/day</cite> |
| **CPU limit** | (cite index="73-1">10 ms CPU time per invocation</cite> |
| Database | (cite index="73-1">D1: 5 GB storage, 5M rows read/day, 100K rows written/day</cite> |
| Cron | (cite index="73-1">Cron triggers included</cite> |

**The catch:** 10 ms of *CPU* is brutal for aggregation work. Network waits don't count against it, so simple queries are fine, but your analytics layer would need to be fully precomputed. Also, (cite index="72-1">from 1 September 2026, D1 queries on Workers Free accounts that exceed daily row read or write limits fail and return errors until the limit resets at midnight UTC.</cite> And Next.js support via the Cloudflare adapter (cite index="70-1">still has gaps — some ISR and revalidation APIs require workarounds or aren't supported</cite>.

**Verdict:** genuinely free *including commercial use*, which Vercel isn't. But more friction for a Next.js app, and the 10 ms CPU ceiling will fight you. Consider it only if you plan to monetise.

### Option 3 — Vercel for the app, Cloudflare for everything else

Hybrid: Next.js on Vercel Hobby, cron triggers on Cloudflare Workers, Postgres on Neon. Adds a third dashboard to manage. Not worth it given Fix A above already solves the cron problem with GitHub Actions.

### Option 4 — a free always-on VM

Some cloud providers offer perpetually-free small VMs (Oracle Cloud's Always Free tier is the commonly cited one). That gets you a real machine with no function timeouts, no request caps, and no commercial-use clause.

**I haven't verified current Oracle terms**, and free VM programs have historically changed or reclaimed idle instances, so treat this as "worth researching" rather than a recommendation. The real cost is ops burden: you'd be managing nginx, systemd, TLS certs, Postgres backups, and OS patching yourself. That's a genuine learning opportunity — and relevant to your OS coursework — but it's a second project layered on top of the first.

### Comparison

| | Vercel + Neon | Cloudflare | Free VM |
|---|---|---|---|
| Monthly cost | ₹0 | ₹0 | ₹0 |
| Commercial use allowed | ❌ | ✅ | ✅ |
| Function timeout | 10 s | 10 ms CPU | None |
| Next.js friction | None | Moderate | None |
| Ops burden | None | Low | **High** |
| Time to first deploy | ~20 min | ~1 hour | ~1 day |
| Recommended for you | ✅ **Yes** | If monetising | Later, if curious |

---

## C.7 What would actually force you to pay

Ordered by likelihood. All of these are years away at your scale.

| Trigger | Threshold | Cost if hit |
|---|---|---|
| You monetise the app | Day one of revenue | Vercel Pro, $20/mo |
| Neon storage exceeded | 0.5 GB — roughly **hundreds of thousands of trades** | Neon Launch, ~$19/mo |
| Vercel bandwidth | 100 GB/month — you'd need thousands of daily users | Vercel Pro |
| Yahoo blocks you | Aggressive polling | Broker API or paid feed |
| You want a custom domain | Vanity | ~₹700/year |

**Realistic assessment:** a single user logging 20 trades a month generates a few hundred KB a year. You will not exhaust 0.5 GB this decade. The storage limit is not your constraint; the Yahoo dependency is.

---

## C.8 The one non-free risk worth planning for

Every other risk here is a quota. This one isn't:

**Yahoo Finance is an unofficial, unsupported dependency.** No SLA, no contract, no notice if it changes. If it breaks or starts blocking you, your app stops working and there is no free equivalent with the same coverage.

Mitigations, in order of effort:

1. **Abstract the data source behind an interface from day one.**
   ```typescript
   interface QuoteProvider {
     getQuote(symbol: string): Promise<Quote>;
     getCandles(symbol: string, from: Date, to: Date): Promise<Candle[]>;
   }
   ```
   Then `YahooProvider implements QuoteProvider`. Swapping providers becomes a one-file change instead of a rewrite. **Do this even though it feels like premature abstraction.** It isn't — it's the single highest-value hour of architecture in the project.

2. **Cache aggressively.** Every quote you fetch goes into `price_cache` with a TTL. Never fetch the same symbol twice in a minute. This reduces your blast radius and your chance of getting rate-limited.

3. **Persist candles you've already fetched.** Once you've reconstructed a fill from 10:32's candle, store that candle. Your historical record then survives the provider disappearing.

4. **Keep a broker API as the documented fallback** in `docs/architecture.md`, so future-you knows the escape route.

---

## C.9 Updated recommendation

**No change to the stack. Two changes to the architecture:**

| # | Change | Replaces |
|---|---|---|
| 1 | Cron jobs run **inside GitHub Actions** as a Node script hitting Neon directly — not as a Vercel endpoint | §11's `/api/cron/daily` design |
| 2 | Analytics are **precomputed nightly** into a cache table; the dashboard only reads | On-request aggregation |
| 3 | Data provider sits behind a **`QuoteProvider` interface** from commit one | Direct Yahoo calls |

Add to your `CLAUDE.md`:

```markdown
# Platform constraints
- IMPORTANT: Vercel Hobby functions time out at 10 seconds.
  Any job that fetches external data in a loop belongs in
  scripts/jobs/ and runs via GitHub Actions, NOT in an API route.
- Analytics dashboard reads from analytics_cache. Never aggregate
  across the full trades table on request.
- All market data access goes through the QuoteProvider interface
  in lib/market/provider.ts. Never call Yahoo directly.
- All jobs must be idempotent. Safe to run twice.
```

---

*This appendix supersedes §11 (background jobs) and §12 (hosting) of the main charter where they conflict.*
