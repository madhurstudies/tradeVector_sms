# Operator's Manual — Working with Claude Code on TradeVector

Your workflow, not the tool's features. How to sit down, work, and stand up
with something committed and understood.

---

## 1. The two surfaces

Install both. Use them for different things.

### VS Code extension — your default, ~80% of the time

Use it for anything where you'll look at a diff before accepting:

- Building a feature across multiple files
- Schema changes and migrations (you want to *see* the SQL)
- UI work (file tree + editor + Claude panel in one window)
- Anything you're not certain about

Why it wins here: side-by-side diffs, you can **edit Claude's proposed change
directly in the diff view before accepting**, plan mode opens as a real Markdown
document you can annotate, and highlighting code sends it as context
automatically.

### CLI — the other 20%

- One-shot questions: `claude -p "what does this Drizzle error mean?"`
- Watching the verify loop run while you read the output
- `!` shell chaining inside a session
- Git operations and terminal-native work
- Later: scripted runs, `/batch` migrations, parallel worktree sessions

Run `claude` in VS Code's integrated terminal and it auto-connects to the IDE —
you get the CLI's full command set *and* VS Code's diff viewer. Best of both.

**They share conversation history.** Start in the panel, continue in the
terminal with `claude --resume`.

---

## 2. Screen setup

```
┌─────────────┬────────────────────────────┬──────────────┐
│  Explorer   │       Editor               │   Claude     │
│             │                            │   (panel)    │
│  src/       │  lib/charges/engine.ts     │              │
│  lib/       │                            │  [prompt]    │
│  docs/      │                            │              │
│             ├────────────────────────────┤              │
│             │ Terminal                   │              │
│             │ ▸ npm run dev              │              │
│             │ ▸ npm run test:watch       │              │
└─────────────┴────────────────────────────┴──────────────┘
```

Settings to change on day one (`Ctrl+,` → Extensions → Claude Code):

| Setting | Set to | Why |
|---|---|---|
| `preferredLocation` | `sidebar` | Claude stays visible while you read code |
| `focusView` | `true` | Hides tool-call noise; you see prompts and answers |
| `useCtrlEnterToSend` | `true` | You'll write multi-line prompts constantly |

Two terminal tabs always running: `npm run dev` and `npm run test:watch`.
The watcher means you see breakage the instant it happens, not when you
remember to check.

---

## 3. The session ritual

Same seven steps every time. It becomes automatic within a week.

```
1. ORIENT   Read NOTES.md. Open today's sprint row. 
2. BRANCH   git checkout -b day-04-charge-engine
3. CLEAR    /clear in Claude — fresh context
4. PROMPT   One task. Full context. Verification command included.
5. REVIEW   Read the diff. Not the chat. The diff.
6. COMMIT   git commit, push
7. NOTE     One line in NOTES.md for tomorrow-you
```

**Step 7 is the one people skip and the one that pays most.** Twenty seconds
writing *"next: DP day-aggregation, stub is in lib/charges/dp.ts, needs a query
against trades by ISIN + IST date"* saves you fifteen minutes of re-orientation
tomorrow. Over 30 days that's seven hours.

---

## 4. Anatomy of a weekday block (2 hours)

Realistic minute-by-minute. Note how little of it is prompting.

| Time | Phase | What you're doing |
|---|---|---|
| 20:15 | **Orient** (5 min) | Read `NOTES.md`. Open `docs/sprint.md`, find today's row. Decide the single deliverable. |
| 20:20 | **Set up** (10 min) | New branch. Start dev server + test watcher. `/clear` in Claude. Open the files you expect to touch. |
| 20:30 | **Work** (60 min) | Prompt. Read what Claude does. Correct early. Usually 2–4 exchanges, not 20. |
| 21:30 | **Review** (20 min) | Read the full diff properly. Run `npm run verify` yourself. Poke the feature in the browser. |
| 21:50 | **Land** (15 min) | Commit with a real message. Push. Write the `NOTES.md` line. |
| 22:05 | **Buffer** (10 min) | Overrun, or finish early and stop. |
| 22:15 | **Stop** | Hard stop. Commit whatever state you're in. |

**Only 60 of 120 minutes is AI-assisted work.** Everyone underestimates this.
If you plan for 120 minutes of prompting, you'll skip review and commit garbage.

### Weekend block (5 hours)

Two 2.5-hour sessions with a real break between — not one five-hour grind.
Your hour-five output is worth a third of your hour-one output.

```
Session A  (2.5h)  Hard thing. Schema, transactions, the tricky logic.
BREAK      (45m)   Leave the desk. Food, walk, anything not a screen.
Session B  (2.5h)  Easier thing. UI, tests, wiring, cleanup.
```

Do the hard thing first. Always. Decision quality degrades across a day.

---

## 5. Review discipline — the part that matters most

You will be accepting code you didn't write, for a month. This section is how
you avoid ending up with a codebase you can't maintain.

### Read the diff, not the chat

Claude's summary of what it did is a *description*. The diff is the *fact*.
They diverge more often than you'd expect. In VS Code, review in the diff
viewer. In the CLI, `/diff`.

### The four-question review

For every change, before accepting:

1. **Does it do what I asked?**
2. **Does it do *more* than I asked?** Scope creep shows up as code, not just
   as ideas. An extra abstraction layer, a helper you didn't need, a "while I
   was here" refactor. Reject it.
3. **What did it assume?** Look for silent defaults, swallowed errors,
   `catch {}` blocks, hardcoded values.
4. **Can I explain this to someone in an interview?** If no, don't accept it
   yet — ask for an explanation, or rewrite it yourself.

### Project-specific red flags

Grep for these before every commit. Better: make it a script.

```json
"scripts": {
  "audit": "bash scripts/audit.sh"
}
```

```bash
#!/bin/bash
# scripts/audit.sh — catches violations of CLAUDE.md rules
fail=0
check() {
  if grep -rn --include="*.ts" --include="*.tsx" "$1" src lib app \
       | grep -v "$2" | grep -q .; then
    echo "❌ $3"
    grep -rn --include="*.ts" --include="*.tsx" "$1" src lib app | grep -v "$2"
    fail=1
  fi
}
check "new Date()"           "lib/time/clock.ts"      "new Date() outside Clock"
check "Date.now()"           "lib/time/clock.ts"      "Date.now() outside Clock"
check "parseFloat\|toFixed"  "lib/money.ts"           "float math — money must be paise"
check "query1.finance\|yahoo" "lib/market/yahoo"      "direct Yahoo call outside provider"
check "\.update(trades\|\.update(orders\|\.update(ledger" "xxxxx" "UPDATE on append-only table"
exit $fail
```

Wire it into `npm run verify`. Now the rules in `CLAUDE.md` are **enforced**,
not merely requested. This is the single highest-value hour of tooling you can
build in week one.

### When to reject and restart

If you've corrected the same thing twice, stop correcting. `/clear`, and write
a better prompt that includes what you learned. A clean session with a sharper
prompt beats a long session carrying failed attempts — the failed attempts are
still in context, still influencing output.

---

## 6. Git workflow

Solo project, so keep it light but not absent.

```bash
# One branch per sprint row
git checkout -b day-07-order-placement

# Commit often, even mid-task
git commit -m "wip: order placement, transaction not atomic yet"

# Squash-merge to main when the row is done and verify passes
git checkout main
git merge --squash day-07-order-placement
git commit -m "feat: market order placement with atomic fund debit"
git push
```

**Why branches matter here specifically:** checkpoints in Claude Code only track
changes made through its file-editing tools — anything done via Bash or an
external process isn't captured. Git is your real undo. Branch before anything
risky and you can always `git checkout main` and walk away.

Pair it with Neon branching for schema work:

```bash
neonctl branches create --name day-07 --parent dev
# let Claude Code run destructive migrations freely
neonctl branches delete day-07   # whatever happens
```

Commit message convention — keep it simple: `feat:`, `fix:`, `test:`, `docs:`,
`chore:`, `wip:`. You'll thank yourself when generating a changelog for your
README in October.

---

## 7. The learning guard

You're building this partly as an internship portfolio piece. A codebase you
can't explain is worth less than a smaller one you can.

**The teach-back rule:** before you commit, close the diff and explain out loud
what the code does and why. If you stumble, you don't understand it yet.

When that happens, one prompt fixes it:

```
Explain lib/orders/place.ts line by line. I need to understand the
transaction boundaries and what happens if the charge calculation throws
midway. Assume I know TypeScript but not Drizzle transactions.
```

Thirty seconds of usage. Worth far more than the code itself.

**Once a week, write something yourself.** Pick one small function from the
week's work, delete it, reimplement it without Claude, and diff against what
was there. It'll be slower and probably worse — that's the point. It tells you
honestly where your own skill level is versus what's in the repo.

---

## 8. When NOT to use Claude Code

| Situation | Why |
|---|---|
| **DSA / competitive programming** | It solves it; you learn nothing. Your own rule, and it's right. |
| **First time using a pattern** | Write it manually once. Transactions, Server Actions, React Context — do the first one yourself. |
| **Anything you'll be examined on orally** | Vivas and interviews don't accept "Claude wrote it." |
| **When you're tired** | Your review quality collapses before your prompting quality does. That's exactly when bad code lands. |
| **Debugging your own logic error** | Finding your own bug teaches you something. Give it 20 minutes before asking. |
| **Deciding architecture** | Claude will argue any position convincingly. Decide yourself, then ask it to critique. |

That last one is worth internalising. Ask *"what's wrong with this approach?"*
rather than *"what approach should I use?"* — you get better information and
you keep ownership of the decision.

---

## 9. Model and effort selection

Chat (claude.ai), Claude Code, and Desktop all draw from the same Pro usage
pool. Managing it is part of the workflow, not an afterthought.

### Chat thread hygiene — the biggest lever

Every turn re-sends the entire conversation. An 80-message thread costs several
times more per message than a fresh one for the same answer.

**One fresh chat per session, not one running thread.** Prime it with three
lines from `NOTES.md` plus today's sprint row:

```
TradeVector day 9. Yesterday: instrument master seeded, 14k NSE+BSE symbols.
Today's row: YahooProvider + price_cache TTL.
Stuck on: cache per-symbol or batch?
```

Full continuity, none of the accumulated weight. Keep one long-lived thread
only for architecture discussions where the history genuinely matters.

### Which model where

| Surface | Situation | Model |
|---|---|---|
| Chat | Daily check-ins, quick questions, "what's next" | Sonnet 5 |
| Chat | Sunday review, architecture calls, conceptually stuck | Opus 5 |
| Code | Charge engine, transactions, schema design | Opus 5 |
| Code | Genuinely stuck debugging | Opus 5 |
| Code | Feature work, wiring, integration | Sonnet 5 |
| Code | UI, boilerplate, CRUD, config | Sonnet 5 |

Roughly 80/20 Sonnet to Opus across the month.

### Effort levels

Opus 5 supports low, medium, high, xhigh, and max, defaulting to high. Step up
to xhigh for demanding coding and agentic work, or max only when a task
justifies unconstrained token spending. Use low and medium liberally — they are
the primary control for token cost and response time.

Effort isn't only reasoning depth. At lower levels Claude makes fewer tool
calls, skips preamble, and reports briefly. At higher levels you get planning
explanations and thorough summaries. That's why `low` is genuinely correct for
boilerplate rather than a compromise.

| Task | Model | Effort |
|---|---|---|
| Charge engine, transaction atomicity, schema | Opus 5 | `xhigh` |
| Stuck debugging | Opus 5 | `xhigh` |
| Feature work, integration | Sonnet 5 | `high` |
| UI components, forms, styling | Sonnet 5 | `medium` |
| Boilerplate, CRUD, renames, config | Sonnet 5 | `low` |
| Explaining existing code to you | Sonnet 5 | `medium` |

### Sprint allocation

| Week | Focus | Setting |
|---|---|---|
| 1 · Sep 14–20 | Charge engine, schema, seams | Opus `xhigh` — the week worth spending on |
| 2 · Sep 21–27 | Auth, data layer, UI shell | Sonnet `high`, `medium` for components |
| 3 · Sep 28–Oct 4 | Order transactions | Opus `xhigh` for the atomic path, Sonnet for views |
| 4 · Oct 5–11 | History, export, responsive, PWA | Sonnet `medium` throughout |

### Rules

- **Set the model at session start, not mid-session.** Switching mid-conversation
  invalidates the prompt cache and forces a slow, expensive uncached turn.
  Decide before you `/clear`.
- **Press `s` in the `/effort` picker for session-only.** Enter saves it as your
  default for that model; `s` applies it to this session only. Use `s` for
  `xhigh` spikes so you don't leave it on.
- **`max` is for frontier problems, not hard-for-you problems.** On most work it
  adds real cost for small gains. The charge engine is `xhigh`, not `max`.
- **Claude Code saves effort per model**, so Opus and Sonnet each keep their own
  level. Set both once and they persist.

---

## 10. Session management

Generic mechanics — `/resume`, `/branch`, `/rewind`, checkpointing — are in
`docs/claude-code-manual.md`. This section is the convention for *this* project.

### The defining constraint

Most session advice assumes you work until the task is done. You don't. You
stop at 22:15 whether or not it's finished. So sessions end two different ways,
and they need different handling.

| End type | Meaning | Protocol |
|---|---|---|
| **Task boundary** | The sprint row is done | Commit → `/clear` → `NOTES.md` line → done |
| **Clock boundary** | Out of time, mid-task | Commit WIP → `NOTES.md` handoff → leave the session named |

The clock-boundary case is the one that costs you if you handle it badly.

### Naming convention

Name every session after its sprint row, the moment you start it:

```
/rename d07-order-placement
```

| Prefix | Use | Example |
|---|---|---|
| `d NN -` | A sprint row | `d07-order-placement` |
| `fix-` | Bug outside the plan | `fix-dp-double-charge` |
| `spike-` | Throwaway experiment | `spike-drizzle-transactions` |
| `learn-` | Understanding existing code | `learn-ledger-balance-flow` |

Why it matters: in November you'll be debugging a charge bug and want to see
how the DP aggregation got built. `/resume`, search "dp", and it's there with
the full reasoning. Unnamed sessions are unfindable.

> VS Code auto-archives sessions after 14 days of inactivity by default. They're
> recoverable from **Archived sessions**, not deleted. Adjust with the
> `archiveInactiveSessions` setting if you want longer.

### Which command, when

| Situation | Action |
|---|---|
| Finished a row, starting the next | `/clear` |
| Same task, context filling up | `/compact focus on the charge engine changes` |
| Mid-task, out of time, resuming tomorrow | Leave it named. Decide tomorrow (see below). |
| Want to try a risky alternative approach | `/branch spike-alt-fill-model` |
| Claude's edits went wrong | `/rewind` → rewind code only |
| Corrected the same thing twice | `/clear` and re-prompt with what you learned |
| Unrelated question mid-task | `/btw` — answer never enters conversation history |

`/btw` is underused and perfect for your situation: *"btw what does Drizzle's
`.transaction()` return?"* gets answered without growing the context you're
paying for on every subsequent turn.

### The overnight handoff — the decision that matters

You stopped mid-task last night. Two options this evening:

**A. Resume** — `claude --resume d07-order-placement`
Keeps full context. But 12-hour-old context is often stale: half of it is
exploration you no longer need, and you pay for all of it on every turn.

**B. Fresh session + primer** — `/clear`, then paste your `NOTES.md` handoff.

> **Rule: if you can describe where you are in three lines, start fresh.
> If you genuinely can't, resume.**

Fresh wins most nights, because your `NOTES.md` discipline gives you the primer
for free. Resume only when you're deep inside one hard problem — the charge
engine's DP aggregation, or a transaction that won't roll back correctly.

### The handoff note

When stopping at a clock boundary, `NOTES.md` gets more than one line:

```markdown
## Day 7 — Oct 1 (incomplete)
Row: order placement server action.
Done:   validation, fund check, order row insert.
Next:   wrap in a Drizzle transaction — debit, order, trade, position,
        ledger must be atomic. Stub at lib/orders/place.ts:64.
Stuck:  unsure whether the charge calc belongs inside the transaction.
        Leaning yes — a throw should roll back the debit.
Session: d07-order-placement (resume if needed)
```

That takes 90 seconds and makes tomorrow's first prompt writeable in one go.

### Weekend blocks

Session A and Session B are **separate sessions**, split across the break.

```
Session A  d12-position-views     (hard thing)
BREAK      /clear before you leave the desk
Session B  d12b-close-flow        (easier thing)
```

Don't carry a 2.5-hour context into a second 2.5-hour block. Quality degrades
and you pay for the whole history on every turn of the afternoon.

### Checkpoints vs git — know the boundary

| Tool | Covers | Doesn't cover |
|---|---|---|
| `/rewind` checkpoints | Edits made by Claude's file tools | Anything via Bash, migrations, external processes |
| Git branch | Everything in the working tree | Database state |
| Neon branch | Database state | — |

**Checkpoints are for "undo that last edit." Git is for "undo this evening."
Neon branches are for "undo that migration."** Use the right one — reaching for
`/rewind` after a bad migration will not save you.

### Week-boundary hygiene

Add to the Sunday ritual: open `/resume` and look at the week's sessions.

- Any still mid-task? Either finish it or write a proper handoff note.
- Any `spike-` sessions you learned from? Record the conclusion in
  `docs/decisions.md` change log, then let them archive.
- Sessions named `d01`–`d06` you'll never reopen? Leave them. They're your
  build log, and they cost nothing sitting there.

---

## 11. How this evolves

### Month 1 (September–October) — Scaffolding

- VS Code extension for almost everything
- Plan mode for anything touching more than two files
- Review every line; you don't know the codebase yet
- Heavy `/clear` discipline — you're jumping between unrelated areas daily
- Prompt style: explicit, spec-referencing, verification command always included

### Month 2–3 (November–December) — Fluency

Now you know the codebase. Shift toward:

- **Subagents for investigation**: *"use subagents to trace how the ledger
  balance is computed across the codebase"* — keeps exploration out of your
  main context
- **More skills**: promote recurring domain knowledge from `docs/` into
  `.claude/skills/`. Order lifecycle, analytics definitions, test conventions.
- **Hooks**: *"write a hook that runs `npm run audit` after every file edit"* —
  turns advisory rules into guaranteed ones
- **`/code-review` before every merge** — a fresh subagent reviews your diff
  with no memory of writing it
- Review shifts from every-line to interface-and-edge-cases

### Month 4+ — Leverage

- **Worktrees** for parallel sessions: build the analytics dashboard in one
  while fixing bugs in another
- **Writer/reviewer pattern**: one session implements, a second session with
  clean context reviews. Fresh context reviews better because it isn't biased
  toward code it just wrote.
- **`/batch`** for wide mechanical changes across the codebase
- **Non-interactive mode** in your GitHub Actions for automated checks
- Prompt style becomes terse — you both know the codebase, so context is shared

### The trajectory

```
Month 1   You direct every step.        Claude writes, you review everything.
Month 3   You define outcomes.          Claude plans, you review decisions.
Month 6   You define problems.          Claude proposes, you choose.
```

The direction is toward **delegating implementation while keeping judgement**.
The thing that must never invert: Claude decides *how*, you decide *what* and
*whether*.

---

## 12. Weekly ritual — Sunday, 30 minutes

| Step | Action |
|---|---|
| 0 | Open `/resume`. Any session still mid-task? Finish it or write a handoff note. |
| 1 | Run `/usage`. Note the weekly percentage and the attribution breakdown. Past 60% by Wednesday? Drop to Sonnet `medium` and do UI work manually. |
| 2 | Review the sprint plan. Tick completed rows. Move slipped ones honestly. |
| 3 | Read `BACKLOG.md`. Delete anything you no longer want. Most of it. |
| 4 | Prune `CLAUDE.md`. Any rule Claude now follows without being told? Delete it, or convert it to a lint rule. |
| 5 | Run `npm run db:snapshot -- production`. Backup. Copy the file off this machine. |
| 6 | Write one paragraph in `NOTES.md`: what worked, what fought you. |

Step 4 matters more than it looks. `CLAUDE.md` should **shrink** over time as
rules become lint rules and hooks. A growing `CLAUDE.md` means you're
accumulating advice instead of enforcement.

---

## 13. Anti-patterns

| Pattern | What happens | Fix |
|---|---|---|
| **Loading all docs every session** | Context fills, quality drops, quota burns | `CLAUDE.md` + `architecture.md` + one section |
| **Accepting without reading the diff** | You own code you don't understand | Four-question review |
| **The 3-hour kitchen-sink session** | Context full of five unrelated tasks | `/clear` between rows |
| **Unnamed sessions** | Unfindable in November when you're debugging | `/rename` to the sprint row, every time |
| **Resuming a stale session by reflex** | Paying for yesterday's dead exploration on every turn | Three-line rule — §10 |
| **Correcting the same thing four times** | Failed attempts pollute context | After two, `/clear` and re-prompt |
| **Prompting while tired** | Review quality fails first; bad code lands | Hard stop at 22:15 |
| **"While you're in there, also…"** | Scope creep as code | One task per session, `BACKLOG.md` for the rest |
| **Asking Claude to decide architecture** | You lose ownership of your own project | Decide, then ask for critique |
| **Skipping `NOTES.md`** | 15 min of re-orientation daily | 20 seconds, non-negotiable |
| **One giant running chat thread** | Every turn re-sends 80 messages of history | Fresh chat per session, primed from `NOTES.md` |
| **Opus at `xhigh` for everything** | Weekly cap gone by Wednesday | Match effort to task — §9 |

---

## 14. Tomorrow morning — the exact sequence

```bash
mkdir tradevector && cd tradevector
git init
mkdir -p docs .claude/skills/indian-charges

# Drop in the files
cp ~/Downloads/CLAUDE.md .
cp ~/Downloads/DECISIONS.md docs/decisions.md
cp ~/Downloads/tradeVector-project-charter.md docs/charter.md
cp ~/Downloads/tradeVector-appendix-D-testing.md docs/testing.md
cp ~/Downloads/tradeVector-appendix-C-cost-audit.md docs/cost-audit.md
cp ~/Downloads/tradeVector-30day-sprint-plan.md docs/sprint.md
cp ~/Downloads/operators-manual.md docs/operators-manual.md
cp ~/Downloads/claude-code-flight-manual.md docs/claude-code-manual.md
cp ~/Downloads/indian-charges-SKILL.md .claude/skills/indian-charges/SKILL.md

echo "# TradeVector" > README.md
echo "" > NOTES.md
echo "# Backlog" > BACKLOG.md

git add -A && git commit -m "docs: project charter, decisions, sprint plan"
```

Then — and only then — spend 15 minutes on `docs/decisions.md`, changing what
you disagree with. Commit that.

Then open VS Code, open the Claude panel, and send the scaffold prompt.

Everything after that is the ritual in §3, sixty times.
