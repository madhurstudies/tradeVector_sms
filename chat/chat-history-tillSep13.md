# Chat History — TradeVector Planning Sessions (through Sep 13)

This is a log of what was discussed and decided, not a duplicate of the docs
themselves. Full content lives in the files listed in §17 — this file is the
narrative thread connecting them: what was asked, what was found, what
changed, and what's still open.

---

## 1. Dev environment — Claude Code CLI vs VS Code on Fedora

**Asked:** which is better for a 120 GB Fedora partition — CLI, VS Code +
extension, or both — if the CLI doesn't eat too much storage.

**Answer:** storage was never the real constraint — the CLI is a lightweight
native binary/npm package, VS Code + extension adds maybe 300–500 MB. On 120 GB
this is negligible either way. Recommended **both**: CLI for raw speed and
scripted work, VS Code for visual diffs and debugging support on coursework.
No conflict installing both — they share config and history.

---

## 2. How to track Pro plan usage

**Asked:** how to check usage on claude.ai Pro.

**Answer:** Settings → Usage on claude.ai, or `/usage` (alias `/cost`) inside
Claude Code. Explained the mechanics: rolling 5-hour window (starts from your
first message in the window, not a fixed clock time) running in parallel with
a weekly cap; claude.ai, Claude Code, and Claude Desktop all draw from the
**same pool**; no proactive warning before you hit the wall.

---

## 3. Usage model deep dive + managing it while vibe coding

**Asked:** explain the usage model in full, and how to manage it while heavily
vibe-coding a full-stack app.

**Covered:** tokens are the real meter, not "messages" — agentic coding turns
(file reads, edits, test runs) cost far more per turn than chat messages.
Management tactics given: scope work into small focused sessions, `/clear`
between unrelated tasks, write a solid `CLAUDE.md` so Claude doesn't re-explore
the codebase every session, batch asks into one message, use lighter models
for boilerplate, commit frequently, and watch the **weekly** cap specifically
since it sneaks up during multi-day sprints — check it early in the week, not
at the end.

---

## 4. App name + database brainstorm (before the project had a name)

**Asked:** name suggestions for a stock market simulator, plus which database
it should use.

**Given:** name options across aviation-flavored (Squawk, TradeVector,
MarketRadar), professional (StockSim, PaperTrade), and punchy (Candlestack,
Ledgerly) categories — leaned toward **Squawk** or **TradeVector** as the
strongest picks. **TradeVector** is the name that stuck (see §6 for a later
naming mix-up and correction).

Database reasoning: relational data (portfolios, transactions, watchlists)
with consistency requirements → **PostgreSQL**, with TimescaleDB as a possible
later add-on for tick-level history, SQLite fine for local prototyping only,
MongoDB explicitly ruled out for a financial ledger.

---

## 5. Claude Code Flight Manual (general guide, not project-specific)

**Asked:** a hyper-detailed guide to using Claude Code CLI and the VS Code
extension, basics to advanced, "how to be a good player of AI agents."

**Produced:** `claude-code-flight-manual.md` — install steps for Fedora
(native installer, dnf repo, npm), CLI basics, VS Code extension setup and
shortcuts, when to use which surface, context management, `CLAUDE.md` design,
the explore→plan→code→verify loop, permissions/safety, session management and
checkpoints, full command reference, skills/subagents/hooks/MCP/plugins,
parallel work patterns, usage economics, common failure patterns, and a
Fedora-specific suggested setup.

This file is **generic** — applies to any project, not just TradeVector.

---

## 6. TradeVector project charter — first big ask

**Asked:** a hyper-detailed initialization document for a Zerodha-inspired
stock market simulator ("solving realism" — real charges, funds, watchlist,
search, floating trade window, analysis dashboard, CSV export, PWA,
NSE+BSE coverage, no charts, single-user-now-multi-later at zero cost).

**Research done before writing:** current Indian brokerage/STT/stamp
duty/GST/DP charge rates (Zerodha's published structure), free NSE/BSE market
data options and their delay characteristics (Yahoo Finance ~15 min delayed,
NSE's own delayed product also 15 min, real-time is a paid/licensed
institutional feed), free-tier hosting comparisons (Vercel/Neon/Render/
Supabase), and yfinance's `.NS`/`.BO` delay behavior.

**Produced:** `traceVector-project-charter.md` (later renamed — see §7),
20 sections covering the realism model, the market-data delay problem and its
fix (hybrid: delayed live view + historical-candle-based fill reconstruction),
the full charges engine with a worked reference case (₹82.72 total charges on
a 100-share intraday round trip — this became the primary regression test),
order lifecycle state machines, corporate actions handling, market calendar,
the recommended tech stack (Next.js/TS/Tailwind/Drizzle/Neon/Auth.js), the
full DB schema with ER diagram, money-as-paise rules, the "background jobs
without background jobs" candle-reconstruction design that avoids needing a
live poller, hosting/backup strategy, UI spec including the floating trade
window layout, PWA/responsive requirements, the analysis dashboard's three
metric families (accuracy, cost, behavioral), CSV vs XLSX decision (CSV won),
a "what you missed" list (corporate actions ranked as the highest-severity
omission), a phased build roadmap, a Claude Code usage strategy for the
project specifically, and a list of 13 open decisions to ratify before
starting.

**Key correction embedded in that response:** pushed back on "buy at LTP" as
unrealistic (LTP is the last completed trade, not your actual fill price) and
on treating the journal/thesis field as optional (it isn't — the behavioral
analytics depend entirely on it being captured before the outcome is known).

---

## 7. Cost audit — "did you actually consider free?"

**Asked:** confirm the entire stack (aside from Claude Pro) is genuinely free.

**Research done:** verified current Vercel Hobby plan terms and Cloudflare
Workers/Pages free tier terms specifically, rather than relying on prior
assumptions.

**Findings:**
- Vercel Hobby is **non-commercial use only** (broadly defined — any
  deployment for anyone's financial gain), but your stated use case (personal
  practice, portfolio piece, free users) is fully compliant. Failure mode is
  a pause, not a bill.
- **Vercel Hobby functions time out at 10 seconds** — this actually broke the
  original cron design (§6's `/api/cron/daily` endpoint doing candle
  reconstruction in a loop would exceed it).
- **Fix:** run the daily job as a plain Node script executed directly by the
  **GitHub Actions runner** (no 10s limit there, up to 6 hrs), not as a Vercel
  endpoint being pinged.
- GitHub Actions gotchas: scheduled workflows on public repos disable after
  60 days of repo inactivity; `schedule` triggers are best-effort with
  10–30 min delays possible — so square-off logic should look up the price at
  the *intended* time from history, not "whatever price exists when the job
  happens to run."
- Compared alternatives: Cloudflare (genuinely allows commercial use on free
  tier, but a brutal 10ms-CPU-per-invocation ceiling), a free VM (real ops
  burden), concluded **no change to the stack**, just the cron architecture.
- Flagged Yahoo Finance itself as the one real risk — unofficial, no SLA —
  mitigated by the `QuoteProvider` interface abstraction (already planned).

**Produced:** `traceVector-appendix-C-cost-audit.md` (renamed — see §8).

---

## 8. Naming correction — TraceVector → TradeVector

**Caught by user:** the charter and cost-audit files used "TraceVector"
throughout, but the intended name (from §4) was **TradeVector**.

**Fixed:** grepped both files for all case variants, ran a global `sed`
replace, renamed the files themselves
(`tradeVector-project-charter.md`, `tradeVector-appendix-C-cost-audit.md`),
and verified zero remaining bad matches. Flagged this as the right instinct
to catch early — a wrong name in source docs propagates into `package.json`,
the PWA manifest, DB name, and every UI string if fed to Claude Code as-is.

---

## 9. Testing strategy — login friction, real-data safety, off-hours market testing

**Asked:** how to test features/changes without re-registering every time,
without corrupting real funds/trade history, and how to test market-hours
behavior while coding at midnight.

**Framing given:** all three problems trace to the same root cause — code
reaching directly for the real world (`new Date()`, live Yahoo calls, real
auth session). Fix is three **seams**: Clock, QuoteProvider, Identity.

**Produced:** `tradeVector-appendix-D-testing.md`, covering:
- `Clock`/`SystemClock`/`FixedClock`/`ScaledClock` + `MarketClock`, with the
  rule that `new Date()` may appear **exactly once** in the codebase.
- `QuoteProvider` given three implementations: `YahooProvider` (real),
  `FixtureProvider` (canned data for tests), `ReplayProvider` (replays a
  recorded real trading day against a scaled clock — a full session replays
  in ~6 minutes at 60x speed, usable at 1 AM with zero network dependency).
- Dev auto-login via `TV_DEV_USER`, with hard guard rails: the app must
  **refuse to boot** if any dev override is set in production.
- Three separate DB environments (test/dev/prod) using Neon's branching
  feature so schema experiments are throwaway.
- A fixture-user catalogue (8 named seed users covering empty state, funded,
  broke, intraday positions, holdings, brackets, a 200-trade analytics
  history generated with a seeded PRNG, and a pending-split scenario).
- Test pyramid: unit (charges, money, clock — the bulk of the value),
  integration (order→fill→position→ledger, using `FixedClock`+
  `FixtureProvider`), E2E (5–8 Playwright tests only, kept minimal).
- A dev toolbar concept for manually driving the clock/data-source/user from
  a floating panel.
- A full pre-launch scenario checklist (market states, price behaviors,
  account states, charge edge cases, corporate actions, viewport sizes).
- Tied back to Claude Code specifically: `npm run verify` is what lets Claude
  iterate autonomously instead of you being the verification loop.

---

## 10. The 30-day sprint plan

**Asked:** compress development to launch in one month, starting Monday
14 September.

**Arithmetic done first:** ~67 realistic usable hours across the 30-day
window after accounting for weekday/weekend availability and ~20% slippage
for missed days — against a full charter estimated at 250–350 hours. That's
roughly 20% of the full scope.

**Reframe:** the analytics features need months of real trade data to be
meaningful anyway (win rate over 8 trades is noise), so the correct month-one
scope is a **trade recorder that captures everything and analyzes almost
nothing** — not a rushed, incomplete dashboard.

**Produced:** `tradeVector-30day-sprint-plan.md`, covering:
- A locked-in v0.1 feature list (charge engine, auth, search, watchlist,
  market orders CNC/MIS, positions/holdings, manual close, funds+ledger,
  **required journal capture at entry**, history, CSV export, charge-profile
  settings incl. DP toggle, theme, responsive down to 380px, PWA, deployed).
- An explicit deferred list (automated SL/TP + candle reconstruction, limit/
  bracket orders, full analytics dashboard, behavioral metrics, benchmark vs
  NIFTY, corporate actions automation, auto square-off job, cron, replay
  provider, E2E tests, dev toolbar, multi-user polish) — ~120 hours saved by
  deferring these to month 2+.
- The rule that makes deferral safe: **build the full schema now**, including
  columns for deferred features, since adding a nullable column to an empty
  table is free but risky once real trades exist.
- Week-by-week milestones and a day-by-day table (~2h weekday / ~5h weekend
  blocks) with named daily tasks and week-ending "gates."
- A daily rhythm schedule slotting the dev block after gym and defence prep
  (30 min PYQs minimum, non-negotiable), with Friday as a rest day.
- A fallback triage order if behind schedule (charge engine and the core
  order→position→close loop are never cut; theming/PWA/responsive are cut
  first).
- A 12-item "definition of done" checklist for v0.1 — none of it about
  charts, analytics, or automation.
- A flag to **check the academic calendar for mid-semester exams before
  committing to the 13 October date** — move the sprint, not the exams.
- Claude Code usage load expectations per week, and a reusable per-task
  prompt template referencing the sprint row + spec section + verify command.

---

## 11. Getting Claude Code to actually understand the project

**Asked:** should Claude Code just read all the charter docs on day one?

**Key correction given:** Claude Code has **no memory between sessions** — a
file read on Monday is gone by Tuesday. The real question isn't "how do I make
Claude understand once," it's "what loads automatically, every session."
Explained the three tiers: `CLAUDE.md` (always loaded, every message — keep
it small), `.claude/skills/` (auto-loaded only when the topic is relevant),
and explicit `@docs/...` mentions (loaded on demand for that task only).

**Produced:**
- `CLAUDE.md` — ready-to-use repo-root file: commands, non-negotiable rules
  (paise money, banned raw `Date()`, append-only tables, `QuoteProvider`
  abstraction, UTC storage/IST rendering), platform constraints (10s Vercel
  timeout, precomputed analytics), domain gotchas (DP per-scrip-per-day,
  Yahoo delay, brokerage cap math), style rules, working agreement.
- `DECISIONS.md` — all 20 open decisions from the charter pre-filled with a
  recommended answer and one-line rationale, split into "locked for v0.1,"
  "deferred to month 2+," and "explicitly rejected" (Mongo, Supabase,
  separate Express backend, Spring Boot, Render, Cloudflare, direct NSE
  scraping, localStorage for trade data) — with a change-log section for
  future amendments instead of silent edits.
- Refined `CLAUDE.md` further by replacing a vague "read the charter" pointer
  with a **precise section map** — a table linking each topic (charges,
  schema, PWA rules, testing seams, etc.) to the exact charter section or
  file, so Claude looks up rather than reloads.
- `indian-charges-SKILL.md` — a worked example of promoting frequently-needed
  domain knowledge (the full charge rate table, computation order, traps like
  DP aggregation and the brokerage cap, the ₹82.72 reference case) out of the
  26k-token charter into a small, auto-loading skill file. Intended to live at
  `.claude/skills/indian-charges/SKILL.md`.

**Also recommended:** a one-time "day zero" orientation session where Claude
reads the full charter/testing/cost-audit/decisions docs once and distills
them into a dense `docs/architecture.md` (~150 lines) — an expensive session
that happens exactly once, after which that distillation becomes the cheap
default context instead of the full charter.

---

## 12. The operator's workflow — what *you* do, not what the tool does

**Asked:** with zero prompts sent yet, what should the actual day-to-day
workflow be across CLI + VS Code, now and as it evolves.

**Produced:** `operators-manual.md`, covering (at the time of writing) 12
sections — since expanded, see §14–15:
- Two-surfaces split: VS Code (~80%, anything you want to review as a diff)
  vs CLI (~20%: one-shot questions, watching verify, shell chaining).
- Screen/settings setup for VS Code.
- The 7-step session ritual: orient → branch → clear → prompt → review →
  commit → note.
- A minute-by-minute breakdown of a real 2-hour weekday block, making the
  point that only ~60 of 120 minutes is actual AI-assisted work — the rest is
  orientation and review, and skipping review is what produces bad commits.
- Weekend block structure (two separate 2.5h sessions with a real break, hard
  thing first).
- **Review discipline** as the core of the document: read the diff, not the
  chat summary, since they diverge; a four-question review checklist (does it
  do what I asked / does it do more than I asked / what did it silently
  assume / can I explain this in an interview); a concrete
  `scripts/audit.sh` grep script to mechanically catch `CLAUDE.md` rule
  violations (raw `Date()`, float money math, direct Yahoo calls, UPDATEs on
  append-only tables) wired into `npm run verify` — converting advisory rules
  into enforced ones.
- Git workflow: one branch per sprint row, squash-merge on completion, paired
  with throwaway Neon branches for risky schema work.
- A "learning guard" — a teach-back rule (explain the diff out loud before
  committing) and a weekly exercise of manually reimplementing one small
  function from that week without Claude, to honestly track your own skill
  level versus what's in the repo.
- An explicit "when NOT to use Claude Code" list: DSA practice, first-time
  patterns, anything examined orally, when tired, debugging your own logic,
  and — importantly — **deciding architecture** (ask "what's wrong with this
  approach" rather than "what approach should I use," to keep ownership of
  the decision).
- A three-stage evolution model: month 1 you direct every step; months 2–3
  you define outcomes and start using subagents/skills/hooks/code-review;
  month 4+ you define problems and use worktrees, writer/reviewer pattern,
  and `/batch`. The invariant that must never invert: Claude decides *how*,
  you decide *what* and *whether*.
- A Sunday 30-minute weekly ritual (check `/usage`, review sprint progress,
  prune `BACKLOG.md`, prune `CLAUDE.md` as rules become enforced lint/hooks,
  DB snapshot backup, one paragraph of notes).
- An anti-patterns table.
- A literal day-1 bash setup sequence.

---

## 13. Model and effort selection (Opus vs Sonnet, effort levels)

**Asked:** which model/effort to use in this chat (used daily for progress
updates) versus in Claude Code itself.

**Covered:**
- **Chat thread hygiene** as the biggest actual usage lever: every turn
  re-sends the full conversation, so an 80-message running thread costs far
  more per message than a fresh one. Recommended **one fresh chat per
  session**, primed with 2–3 lines pulled from `NOTES.md` plus the day's
  sprint row, keeping a long-lived thread only for genuine architecture
  discussions.
- Model split: **Sonnet 5** for daily check-ins/quick questions in chat and
  for most Claude Code feature/UI work; **Opus 5** for weekly architecture
  reviews in chat and for the hard problems in code (charge engine,
  transaction atomicity, schema design, genuinely stuck debugging).
  Roughly 80/20 Sonnet-to-Opus overall.
- Effort levels (`low`/`medium`/`high`/`xhigh`/`max`) explained as affecting
  more than reasoning depth — lower levels mean fewer tool calls and less
  preamble, which is why `low` is genuinely correct for boilerplate, not a
  compromise.
- Mapped both model and effort onto each week of the sprint plan.
- Four practical rules given: set the model **before** `/clear`, not
  mid-session (switching mid-conversation invalidates the prompt cache and
  forces an expensive uncached turn); use the `s` key in the effort picker
  for session-only bumps to `xhigh`; reserve `max` for genuinely frontier
  problems, not just hard-for-you ones; check the `/usage` breakdown weekly.

---

## 14. Confirming the operator's manual was actually updated

**Asked:** is the operator's manual updated with the model/effort plan from
§13?

**Answer:** no — that discussion had been conversational only. Corrected by
inserting a new §9 ("Model and effort selection") into `operators-manual.md`,
renumbering the sections that followed, and adding two rows to the
anti-patterns table plus a sharpened line in the Sunday ritual (checking the
`/usage` **attribution breakdown**, not just the percentage, and reacting by
Wednesday if past 60% for the week).

---

## 15. Session management for this specific project

**Asked (with the general flight manual re-uploaded for reference):** is
project-specific session management documented anywhere, beyond the generic
CLI mechanics already in the flight manual?

**Gap found:** the flight manual has generic `/resume`/`/branch`/`/rewind`
mechanics, but nothing project-specific existed — no naming convention, and
no handling for the fact that your sessions end at a fixed clock time
(22:15) regardless of whether the task is actually finished.

**Fixed:** inserted a new §10 ("Session management") into
`operators-manual.md`:
- Distinguished **task-boundary** endings (row done → `/clear`, one
  `NOTES.md` line) from **clock-boundary** endings (out of time mid-task →
  commit WIP, leave the session named, write a fuller handoff note).
- A naming convention: `d07-order-placement` for sprint rows, `fix-`/`spike-`
  /`learn-` prefixes for other session types — set via `/rename` at session
  start — so that a future debugging session can find the reasoning behind
  a specific piece of logic months later.
- A command-selection table (`/clear` vs `/compact` vs `/branch` vs
  `/rewind` vs `/btw`), highlighting `/btw` as underused for side questions
  that shouldn't grow the paid context.
- **The overnight-handoff rule**: if you can describe where you left off in
  three lines, start a fresh session with that primer; only resume the actual
  session when you're genuinely deep inside one unresolved hard problem —
  because 12-hour-old context is often half-stale and you pay for all of it
  on every subsequent turn.
- A concrete `NOTES.md` handoff-note template for clock-boundary stops.
- Clarified the boundary between three different "undo" mechanisms:
  `/rewind` checkpoints (Claude's file-tool edits only — not Bash or
  migrations), git branches (the working tree), and Neon branches (database
  state) — each covers a different kind of mistake.
- Added a week-boundary hygiene step to the Sunday ritual (check `/resume`
  for any sessions still mid-task before the week closes).
- Updated the day-1 setup bash sequence to also copy the operator's manual
  and the general flight manual into `docs/`, since §10 now references the
  latter by path.

---

## 16. Step 0 — the literal day-1 kickoff

**Asked:** walk through step 0 for day 1, with all docs already saved.

**Given:** a concrete, ordered sequence to run **the night before** coding
starts (not to burn block-one time on setup):
- **Block A** — tooling: verify/install Node 22+ (via `nvm`, not raw dnf),
  install `gh`, install Claude Code via the native installer, `claude doctor`
  to sanity-check, install the VS Code extension and set the three
  recommended settings (`preferredLocation: sidebar`, `focusView: true`,
  `useCtrlEnterToSend: true`).
- **Block B** — accounts: sign into Vercel and Neon via GitHub, create the
  Neon project (`tradevector`), copy the pooled connection string for
  tomorrow. No project created on Vercel yet.
- **Block C** — repo skeleton: `git init`, create `docs/` and
  `.claude/skills/indian-charges/`, copy in every doc produced so far with
  their final names, write a `.gitignore`, first commit, push to a **private**
  GitHub repo via `gh repo create`.
- **Block D** — ratify `docs/decisions.md`: spend 15 minutes actually
  changing anything you disagree with and deleting the instruction line,
  then commit — flagged as the step people skip and shouldn't, since an
  unratified decisions file means Claude Code guesses inconsistently across
  sessions.
- A short verification checklist to run before stopping for the night.
- The exact **Day 1, 20:15** sequence: set model to Sonnet at `medium`
  (scaffolding, not hard thinking), `/rename d01-scaffold`, the scaffold
  prompt itself (Next.js 15 + TS strict + Tailwind + Drizzle, a `/health`
  page, npm scripts including `verify`), review, commit, then `npx vercel` /
  `npx vercel --prod` to get something live. Success criterion stated
  explicitly: **an empty page on the public internet, nothing more.**

---

## 17. Should the workflow connect Claude to GitHub Actions?

**Asked:** analyze whether wiring Claude itself into GitHub (the `@claude`
GitHub App / Action) is worth it, versus manual 2-hour grinding.

**Research done:** checked current terms on whether Claude's GitHub Action
usage draws from the same Pro/Max subscription quota as interactive sessions.

**Finding:** it does — the Action shares the same 5-hour and weekly limits as
interactive Claude Code sessions (a paused June 2026 billing change would have
split this onto separate API billing, but the pause means it still draws from
the normal subscription as of now). So it doesn't add capacity, it spends the
same already-scarce budget somewhere unsupervised.

**Verdict given:** **don't** wire up Claude's GitHub Action for v0.1.
Reasoning: its real value (async response to issues/PRs from teammates) isn't
relevant solo; setup cost (~2–3 hrs: GitHub App, OAuth token, secrets,
workflow file, discovering that Claude's commits don't trigger your own CI by
default) is non-trivial against a 67-hour budget; and it pulls you further
from the hands-on understanding the project is partly meant to build.

**Do instead:** a **plain** GitHub Actions CI workflow (`npm run verify` +
the `scripts/audit.sh` grep script from §12) — zero quota cost, deterministic
enforcement of `CLAUDE.md`'s invariants on every push, for free, forever.

**Also flagged:** commute-time `@claude` usage from the phone specifically
rejected — unreviewable diffs on a moving-vehicle phone screen, and that time
slot is already claimed by CDS prep, which is the stated primary track.

**Suggested addition to `DECISIONS.md`:** a new row recording "No for v0.1"
on the Claude GitHub Action, with the rationale and explicit revisit
conditions (collaborators join, repo goes public, upgrade to Max, or the
codebase stabilizes in month 3+).

---

## 18. This file

**Asked:** produce a chat-history script of everything discussed, excluding
the full content of docs already delivered, for saving as
`chat/chat-history-tillSep13.md`.

This document is that log.

---

## File inventory — everything produced so far

| File | What it is |
|---|---|
| `claude-code-flight-manual.md` | Generic Claude Code CLI + VS Code guide (§5) |
| `tradeVector-project-charter.md` | The core 20-section project spec (§6) |
| `tradeVector-appendix-C-cost-audit.md` | Zero-cost stack verification + cron fix (§7) |
| `tradeVector-appendix-D-testing.md` | Testing seams, fixtures, verification loop (§9) |
| `tradeVector-30day-sprint-plan.md` | The compressed one-month build plan (§10) |
| `CLAUDE.md` | Repo-root always-loaded rules file (§11) |
| `DECISIONS.md` | Pre-filled, ratifiable decisions log (§11) |
| `indian-charges-SKILL.md` | Example on-demand skill file (§11) |
| `operators-manual.md` | Daily workflow, review discipline, session management, model/effort strategy (§12, §13–15) |
| `chat-history-tillSep13.md` | This file |

---

## Open items — things only you can close

- [ ] **Check the academic calendar** for mid-semester exams inside the
      14 Sep – 13 Oct window before treating that end date as fixed (§10).
- [ ] **Ratify `DECISIONS.md`** — actually read and edit the 20 pre-filled
      rows, delete the review-flag line, commit (§16, Block D).
- [ ] **Add the GitHub Action decision** (§17) as a new row in
      `DECISIONS.md` if you agree with the "no for v0.1" call.
- [ ] Record one or two real trading days of 1-minute candles once you're
      past week 1, for the `ReplayProvider` fixture (§9).
- [ ] Decide whether to buy a custom domain later, or stay on the Vercel
      subdomain indefinitely (§6, open decision #12 — currently deferred).
