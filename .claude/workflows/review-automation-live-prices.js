export const meta = {
  name: 'review-automation-live-prices',
  description: 'Review the uncommitted TradeVector diff (automation, analytics, live prices) across three dimensions, then adversarially verify every finding',
  phases: [
    { title: 'Find', detail: 'three independent reviewers, one dimension each' },
    { title: 'Verify', detail: 'three refuters per finding, majority decides' },
  ],
}

const CONTEXT = `You are reviewing the UNCOMMITTED working tree of the TradeVector repo (cwd). Get the change set with:
  git status --short            (untracked files are part of the change — read them whole)
  git diff                       (tracked changes)
The tracked baseline is commit e340af4. The project's CLAUDE.md rules apply (integer paise, no new Date() outside lib/time/clock.ts, orders/trades/ledger_entries append-only, placeMarketOrder() the only write path, bars decide resting things, jobs idempotent, never poll when the market is closed or the tab is hidden).
Report ONLY concrete defects you can point at with file:line and a failure scenario (inputs/state → wrong output, wrong money, wrong time, double write, crash, missed refresh). No style nits, no speculation, no "consider". If a suspected defect is already covered by a test that proves it fine, drop it. Read the actual code before claiming — do not review from the diff hunks alone when the surrounding function matters.`

const FINDINGS = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          file: { type: 'string' },
          line: { type: 'integer' },
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          scenario: { type: 'string', description: 'concrete inputs/state → concrete wrong outcome' },
          evidence: { type: 'string', description: 'the code lines that show it, quoted' },
        },
        required: ['title', 'file', 'line', 'severity', 'scenario', 'evidence'],
      },
    },
  },
  required: ['findings'],
}

const VERDICT = {
  type: 'object',
  properties: {
    refuted: { type: 'boolean', description: 'true if the finding is NOT a real defect' },
    reason: { type: 'string' },
    fix: { type: 'string', description: 'if real: the smallest fix, in one or two sentences' },
  },
  required: ['refuted', 'reason'],
}

const DIMENSIONS = [
  {
    key: 'money',
    prompt: `${CONTEXT}

Dimension: MONEY and the append-only ledger. Focus on lib/trading/place-order.ts (the new \`execution\` / \`queued\` paths: fill price, slippage 0 when exact, order type, exit_reason, squareoff_penalty_paise inside total_paise, the ledger CHARGE row, charge_breakdowns), lib/trading/queue-order.ts (LIMIT commitments of cash/shares, marketable fills at the better price, reservedForQueued, fillQueuedOrders at the session open), lib/trading/corporate-actions.ts (quantityFactor, rescalePosition flooring, dividend ledger rows, applyDueActions idempotency, adjusted cost basis on close), lib/analytics/compute.ts + load.ts + cache.ts (paise arithmetic, division by zero, R multiples, drawdown, charges % of gross, the cache refresh after closes), lib/trading/plan.ts (order_modifications rows, sl_widened). Check every arithmetic on money uses lib/money.ts helpers and that no UPDATE touches orders/trades/ledger_entries.`,
  },
  {
    key: 'time',
    prompt: `${CONTEXT}

Dimension: TIME, BARS and AUTOMATION. Focus on lib/trading/triggers.ts (evaluateStop / evaluateLimit / squareOffReference edge cases: both stop and target in one bar, gaps, the entry bar skipped via barsAfter, the 15:20 bar missing), lib/trading/automation.ts (the order of the four steps, stops_checked_at cursor advance — can a bar be evaluated twice or skipped? — timeframeCovering, getCandlesCached and its TTL vs a pinned clock, square-off of overdue days, per-user vs global scope, idempotency when run twice, corporate actions applied before stops), lib/market/candles.ts, lib/trading/automation-deps.ts, scripts/jobs/automation.ts, app/(app)/trade/actions.ts (checkNow throttle with the market clock, the \`since >= 0\` change, checkOnLoadAction), lib/trading/queue-order.ts sessionOpenPrice (day open only when the quote is today's after 09:15), and the new cache TTLs (lib/market/quotes.ts CACHE_TTL_OPEN_MS 5 s, lib/chart/candle-cache.ts 5 s). Also: any new Date()/Date.now() outside lib/time/clock.ts, any IST/UTC day-boundary mistake.`,
  },
  {
    key: 'ui',
    prompt: `${CONTEXT}

Dimension: LIVE REFRESH and UI DATA FLOW. Focus on components/auto-refresh.tsx (interval from the localStorage pref via useLocalPref, useTransition in-flight guard written through a ref in an effect, the 45 s client-side check throttle, visibility handling, cleanup, StrictMode double effects), components/check-on-load.tsx (the cancellation removed — is a refresh after unmount safe?), components/trade/trade-window-host.tsx + trade-launcher.tsx (useSyncTradeWindow: an open window takes fresh props for the same instrument — can it clobber the user's in-progress side/product/qty, loop, or update the wrong window when two launchers for the same scrip exist e.g. MIS and CNC rows?), components/chart/chart-panel.tsx (interval from the pref, delayed badge from generatedAt, effect deps), components/settings/refresh-select.tsx + lib/market/refresh.ts (refreshMs parsing, hydration mismatch between server fallback and stored value), the DELAYED badge gating in components/quote-cell.tsx, positions-table.tsx, trade-window.tsx (isDelayed > 120 s), components/settings/corporate-action-form.tsx (the key={values.instrumentId} remount trick under React 19's post-action form reset), app/(app)/settings/page.tsx, and the pages that now render <AutoRefresh> (dashboard, orders, chart). Consider Next.js 16 App Router semantics: router.refresh() inside startTransition, server components re-render while client state persists.`,
  },
]

const results = await pipeline(
  DIMENSIONS,
  (d) => agent(d.prompt, { label: `find:${d.key}`, phase: 'Find', schema: FINDINGS }),
  async (found, d) => {
    if (!found) return []
    const list = found.findings.slice(0, 8)
    if (found.findings.length > 8) log(`find:${d.key}: verifying 8 of ${found.findings.length} findings (rest dropped)`)
    return parallel(
      list.map((f) => () =>
        parallel(
          ['correctness: is the described wrong outcome actually produced by this code?', 'reproduce: walk the exact inputs through the code path line by line', 'context: does a test, a guard elsewhere, or a caller invariant already prevent it?'].map((lens) => () =>
            agent(
              `${CONTEXT}

A reviewer claims this defect. Try to REFUTE it through the ${lens}. Read the real code at the cited location and around it. Default to refuted=true if you cannot demonstrate the failure.

Title: ${f.title}
File: ${f.file}:${f.line}
Scenario: ${f.scenario}
Evidence: ${f.evidence}`,
              { label: `verify:${d.key}:${f.file.split('/').pop()}`, phase: 'Verify', schema: VERDICT },
            ),
          ),
        ).then((votes) => {
          const v = votes.filter(Boolean)
          const real = v.filter((x) => !x.refuted).length >= 2
          return { ...f, dimension: d.key, real, votes: v }
        }),
      ),
    )
  },
)

const all = results.flat().filter(Boolean)
const confirmed = all.filter((f) => f.real)
const refuted = all.filter((f) => !f.real).map((f) => ({ title: f.title, file: f.file, line: f.line, why: f.votes.map((v) => v.reason).join(' | ') }))
log(`${all.length} findings, ${confirmed.length} survived verification`)
return { confirmed, refuted }