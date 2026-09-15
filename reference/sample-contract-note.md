# Sample contract note from Zerodha's brokerage calculator — read-through

Source: the "+ Contract note" button on zerodha.com/brokerage-calculator,
five equity trades added, screenshot taken 15 Sep 2026. Analysed against
the engine in `lib/charges/` and against the calculator's own JavaScript
(`zerodha.com/static/js/brokerage.js`, functions `calculate_ecn_equity`,
`calculate_ecn_del`, and the `ecn_btn.onclick` aggregator).

**Verdict: it matches our verification.** Every line is reproduced by the
rules the engine already implements. The ₹1.15 gap on ₹1,134 of charges
is entirely explained below, and one of the differences is a case where
the sample note is wrong and the engine is right.

## What the note shows

| # | Type | Buy | Sell | Qty | Gross |
|---|---|---|---|---|---|
| 1 | Intraday | 1000 | 1100 | 400 | 40,000.00 |
| 2 | Delivery | 1000 | 1100 | 400 | 40,000.00 |
| 3 | Delivery | 120 | 150 | 4 | 120.00 |
| 4 | Delivery | 120 | 80 | 4 | −160.00 |
| 5 | Intraday | 100 | 90 | 2 | −20.00 |

Gross 79,940.00 · charges 1,134.39 · net 78,805.61.
Brokerage 40.11 · STT 952.00 · Exchange txn 51.64 · GST 16.81 · SEBI 1.68 · Stamp 72.15.

## How the note computes each figure (from its source)

The note does not recompute charges. For brokerage, STT, exchange txn,
GST and SEBI it **copies each trade's already-rounded value from the
calculator panel** and sums. Only stamp duty is computed at note level.

| Line | Note's rule | Engine's rule | Same? |
|---|---|---|---|
| Brokerage | per leg `min(0.03 %, ₹20)`, 2 dp; #5 is 0.06 + 0.05 | identical | ✅ 40.11 |
| STT | per trade, `Math.round` to the rupee: 110 + 840 + 1 + 1 + 0 | per **leg** to the rupee: 110 + 840 + (0+1) + (0+0) + 0 | ❌ 952 vs 951 — see §A |
| Exchange txn | per trade: 0.00297 % and IPFT 0.0001 % each to 2 dp, summed | per leg, same two components | ⚠ 51.64 vs 51.65 — see §B |
| SEBI | per trade, ₹10/crore to 2 dp | per leg | ✅ 1.68 |
| GST | per trade, 18 % of (brokerage + exch + SEBI) to 2 dp | per leg | ⚠ 16.81 vs 16.80 — see §B |
| Stamp duty | **note level**: total buy turnover per product × rate, **to 2 dp, no rupee rounding** — 12 + 60 + 0.15 | per leg, **to the rupee**: 12 + 60 + 0 | ❌ 72.15 vs 72.00 — see §C |
| DP | not modelled (`// var dp = 15.34` commented out) | ₹15.34 per ISIN per day on delivery sells | n/a — engine run with DP off for this comparison |

Engine output for the same five trades (`roundTrip()` per row, DP off):

```
1 Intraday   brk 40.00  stt 110.00  exch 25.79  sebi 0.84  stamp 12.00  gst 11.99  total 200.62
2 Delivery   brk  0.00  stt 840.00  exch 25.79  sebi 0.84  stamp 60.00  gst  4.79  total 931.42
3 Delivery   brk  0.00  stt   1.00  exch  0.03  sebi 0.00  stamp  0.00  gst  0.00  total   1.03
4 Delivery   brk  0.00  stt   0.00  exch  0.02  sebi 0.00  stamp  0.00  gst  0.00  total   0.02
5 Intraday   brk  0.11  stt   0.00  exch  0.02  sebi 0.00  stamp  0.00  gst  0.02  total   0.15
TOTAL        brk 40.11  stt 951.00  exch 51.65  sebi 1.68  stamp 72.00  gst 16.80  charges 1133.24
NOTE         brk 40.11  stt 952.00  exch 51.64  sebi 1.68  stamp 72.15  gst 16.81  charges 1134.39
```

### A. STT — ₹1, and it is the aggregation level, not the rule

Trade 4: buy ₹480 + sell ₹320. The note rounds STT on the **trade** (both
legs together): 0.1 % × 800 = 0.80 → ₹1. The engine rounds each **leg**:
0.48 → ₹0 and 0.32 → ₹0. Same rule (nearest rupee), different grouping.

The real contract note groups differently again — STT is a single figure
for the whole note (all trades of the day), computed by the exchange. So
neither the sample note nor the engine is exactly the note; both are
within ₹0.50 per trade of it. This is the one thing a real contract note
with several small trades would pin down. It is in `BACKLOG.md` with a
design (incremental day-level rounding, the same pattern as DP) if it ever
matters — at ₹20 brokerage and ₹15.34 DP per trade, it does not yet.

### B. Exchange txn and GST — one paisa each, and they cancel

Trade 5: the note computes exchange charge on the round trip's combined
₹380 turnover (0.011 → ₹0.01); the engine on each leg (₹200 → 0.01,
₹180 → 0.01). GST then differs the other way on trade 3. Sub-paisa
aggregation noise; the two differences net to zero.

### C. Stamp duty — the note is wrong, the engine is right

The note shows ₹72.15: it multiplies the day's buy turnover by the rate
and keeps the paise. But the **Indian Stamp (Collection of Stamp-Duty
through Stock Exchanges…) Rules, 2019** say the duty collected "shall be
rounded off to the nearest rupee… fifty paise or more… increased to one
rupee… less than fifty paise… ignored". Zerodha's own calculator panel
does exactly that (`Math.round`) — only its contract-note aggregator
forgot to. The engine follows the statute and the calculator: ₹72.

So on this sample the engine is ₹0.15 closer to a real note than the
sample is, and ₹1 further away on STT because of grouping. Net ₹1.15 on
₹1,134 — 0.1 %.

## What this confirms

- Brokerage cap per executed order, both legs — including that a ₹200
  order costs 6 paise, not ₹20.
- STT intraday sell-only, delivery both sides, to the rupee.
- NSE exchange line = 0.00297 % + IPFT 0.0001 %, each rounded, summed.
- GST on the rounded (brokerage + exchange + SEBI) lines only — STT and
  stamp duty are outside it (if they were inside, GST here would be
  ~₹200, not ₹16.81).
- SEBI ₹10/crore.
- Charges total is a plain sum of the lines; net = gross − charges.

## What this does not tell us

- The DP line (the tool omits it).
- Whether STT and stamp duty are rounded per trade, per scrip-day, or per
  note on a real contract note. Only a real note with two or more small
  trades answers that — still the one item worth adding to
  `reference/contract-notes/`.
