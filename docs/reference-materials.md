# Reference materials

What I need from you to keep the realism honest, where to put it, and what
each item is used for. Everything else the sprint needs is public and I fetch
it myself (the list at the bottom is so you don't gather it twice).

**Drop files into `reference/` at the repository root** (sibling of `docs/`),
using the sub-folders below. `.gitignore` excludes everything under
`reference/` except `*.md` — your documents stay local; only the notes I
write about them (`reference/*.md`) are tracked. `git status` will never
list a PDF, CSV or screenshot from there.

Redact on every document: name, PAN, client ID, address, bank details.
Keep: dates, symbols, quantities, prices, every charge line, totals.

---

## 1. Contract notes — the one thing that matters most

`reference/contract-notes/`

Zerodha Console → Reports → Contract notes → download PDF. One note per
trading day. Ideally three days that between them show:

| Want a day with… | Because it proves |
|---|---|
| a **delivery (CNC) sell** | how the DP charge appears (line, amount, whether ₹13 + GST is shown as ₹15.34 or split) |
| an **intraday (MIS) round trip** | the STT on the sell leg and the ₹20 cap per executed order |
| **two orders in the same scrip on one day** | whether STT and stamp duty are rounded to the rupee **per contract note** (day total) or per trade — the only open question left in the charge engine, and no public source answers it |
| a **BSE** trade, if you ever did one | the BSE exchange-charge line, with no IPFT |

Used for: `lib/charges/engine.ts` (day-level rounding, if the note says so),
the trade-history page (Week 4 Mon) so it reads like a note, and the charge
breakdown stored on every trade.

Name them `YYYY-MM-DD.pdf`. Any number is fine; one is enough to start.

## 2. Ledger and tradebook exports

`reference/console/`

From Zerodha Console:

- **Funds → Ledger** — export as CSV or XLSX for any month with trades.
  Shows how charges, DP, and settlement obligations actually post to the
  ledger (per day, netted, or per trade). This decides the shape of
  `ledger_entries` rows the Week 3 exit path writes.
- **Reports → Tradebook** — CSV export, any range. Its column set is what
  the Week 4 CSV export should mirror, so it opens in Sheets the way you are
  already used to.
- **Reports → P&L** — one PDF or CSV. Shows how realised and unrealised P&L
  are presented net of charges, and the "charges" summary block.

## 3. Kite screenshots — optional

`reference/kite/`

Only if convenient. Charter §13 already specifies the layout; these resolve
the details a mockup leaves out (exact badge wording, column order, empty
states, colours in dark mode).

- Order window: a BUY and a SELL, both CNC and MIS tabs, showing the
  charges popover
- Positions page with one open MIS position
- Holdings page with one holding (P&L columns visible)
- Funds page
- Orders page with an executed and a rejected order (the rejection message
  is the useful part — e.g. MIS on a trade-for-trade scrip)

PNG or JPG, any names.

## Received so far

| Item | Where | Checked in |
|---|---|---|
| Zerodha charges page, Equity tab (PDF, 15 Sep 2026) | `reference/Zerodha brokerage charges….pdf` | `reference/zerodha-charges-page.md` — all rates match |
| Sample contract note from the calculator (screenshot, 5 trades) | chat | `reference/sample-contract-note.md` — every line explained |
| Decisions 1–3 | `reference/answers.md` | adopted, plus a 4th on BSE groups |

## 4. Decisions — answers, not documents

Three realism facts turned up while probing the data sources; the charter is
stale on each. My proposed default is in bold. Reply in chat or write
`reference/answers.md` — one line each.

1. **Tick size.** Since June 2024 NSE ticks are ₹0.01 below ₹250, ₹0.05
   above, reviewed monthly. **Default: per-instrument tick, set from the
   last close by the instrument-sync job**; fills and break-even use it.
2. **Trade-for-trade scrips.** NSE BE/BZ series and BSE T/XT/Z groups allow
   delivery only; Kite refuses MIS. **Default: keep the series on the
   instrument row and refuse MIS with the broker's message.**
3. **Fill rounding.** Charter §5.3 says round the slipped fill to the
   nearest tick — optimistic half the time. **Default: buys round up to the
   tick, sells down**, the rule `breakEvenPrice()` already uses.

Also still open from `docs/progress.md` §4: the Neon restore window
(a console setting).

---

## Already sourced — nothing to do

| Material | Where I got it | State |
|---|---|---|
| Charge rules and rounding, to the paisa | Zerodha's calculator source, `zerodha.com/static/js/brokerage.js` | in the engine; transcription in `lib/charges/__tests__/reference-cases.ts` |
| Trading holidays 2026 | exchange calendar (NSE circular mirror) | `lib/market/holidays-2026.ts`, synced weekly |
| Quotes, NSE + BSE, with the quote timestamp | Yahoo `v8/finance/chart/<SYM>.NS` / `.BO` — reachable, no crumb; the 15-minute lag is visible in `regularMarketTime` | Week 2 Thu |
| NSE instrument master (2,585 rows, ISIN, series) | `nsearchives.nseindia.com/content/equities/EQUITY_L.csv` | Week 2 Wed |
| BSE instrument master (scrip code, id, ISIN, group) | `api.bseindia.com/BseIndiaAPI/api/ListofScripData/w?…` | Week 2 Wed |
| Tick-size circular | NSE, June 2024 | decision 1 above |
| Per-scrip MIS margins | Zerodha margin calculator export | month 2 — charter uses a global 5× for v0.1 |
| Corporate actions (splits, dividends) | Yahoo chart `events`, NSE CA feed | month 2 |

If you have a source you trust more than any of these — an NSE circular, a
Varsity chapter, a broker's FAQ — drop it in `reference/misc/` with a
one-line note in the filename saying what it is for.
