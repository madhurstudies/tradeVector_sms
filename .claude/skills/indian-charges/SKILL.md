---
name: indian-charges
description: Indian equity trading charge structure for NSE/BSE — brokerage, STT, exchange transaction charges, SEBI fees, stamp duty, GST, and DP charges. Use when implementing, modifying, testing, or debugging anything in lib/charges/, when computing trade costs or break-even prices, or when a task mentions brokerage, STT, stamp duty, GST, DP charges, or net P&L.
---

# Indian equity charge structure

Seven charges apply to an equity trade. All rates below are the **defaults**
stored in `charge_profiles`; every one is user-overridable, so never hardcode.

The authority is **Zerodha's own calculator code** —
`zerodha.com/static/js/brokerage.js`, functions `cal_intra()` and
`cal_delivery()` (read 15 Sep 2026). The engine reproduces it to the paisa on
every Appendix A case; the transcription and its rounding rules are in
`lib/charges/__tests__/reference-cases.ts`.

## Rate table

| Charge | Delivery (CNC) | Intraday (MIS) | Side | Rounded to |
|---|---|---|---|---|
| Brokerage | ₹0 | `min(0.03% of turnover, ₹20)` per executed order | Both | paisa |
| STT | 0.1% | 0.025% | Delivery: **both**. Intraday: **sell only** | **rupee** |
| Exchange txn | NSE 0.00297% **+ IPFT 0.0001%**; BSE 0.00375%, no IPFT | same | Both | paisa each, summed |
| SEBI turnover fee | ₹10/crore (0.0001%) | ₹10/crore | Both | paisa |
| Stamp duty | 0.015% | 0.003% | **Buy only** | **rupee** |
| GST | 18% on (brokerage + exchange txn + SEBI) | same | Both | paisa |
| DP charge | ₹13 + GST = ₹15.34 | N/A | **Sell only**, once per ISIN per day | — |

## Order of computation

1. Compute turnover = `quantity × fill_price`
2. Compute brokerage (apply the ₹20 cap — it's a cap, not a flat fee)
3. Compute STT, exchange txn (+ IPFT on NSE), SEBI fee, stamp duty
   independently from turnover
4. Round: STT and stamp duty to the nearest **rupee** (paisa first, then
   rupee — `Math.round(x.toFixed(2))` in Zerodha's code); everything else to
   the nearest paisa. IPFT is rounded separately and added into the exchange
   line.
5. Compute GST on the sum of the **rounded** (brokerage + exchange txn + SEBI)
   **only**, rounded to the paisa
6. Add DP if this is a delivery sell and DP hasn't already been charged for
   this ISIN on this trading day
7. Sum the rounded lines — never round the total

## Traps

- **DP is per scrip per DAY, not per trade.** Two sells of RELIANCE on the same
  day = one DP charge. Two different scrips = two charges. Requires a day-level
  query against existing trades, not a per-trade calculation.
- **GST does not apply to STT or stamp duty.** Only to brokerage, SEBI fee, and
  exchange transaction charges.
- **Brokerage cap is `min()`, not flat ₹20.** A ₹5,000 intraday order costs
  ₹1.50 in brokerage, not ₹20.
- **Stamp duty is buy-side only.** A sell order has zero stamp duty.
- **STT asymmetry:** delivery charges both sides, intraday only the sell.
- **STT and stamp duty round to the rupee.** ₹25.25 of STT is ₹25; ₹0.15 of
  stamp duty on a ₹5,000 intraday buy is ₹0. This is what makes the charter's
  ₹82.72 round trip come out exactly.
- **NSE has IPFT, BSE does not.** ₹10/crore, rounded on its own, shown inside
  the exchange line. Fold it into a single 0.307 bps rate and small trades
  come out a paisa off.
- Never use floating point. All money is `BIGINT` paise via `lib/money.ts`.
  `roundToRupee`, `roundToUnit`, `divCeil` and `ratioBps` exist for exactly
  the operations above; the linter rejects `pricePaise * x`, `Math.round` on
  a paise value and `as Paise`.

## Reference cases

`calculateCharges` must reproduce these exactly. Full set lives in
`lib/charges/__tests__/reference-cases.ts`.

**Intraday buy, ₹1,00,000 turnover, NSE** (Zerodha's calculator, live):
```
brokerage     min(100000 × 0.0003, 20)           = ₹20.00
exchange txn  100000 × 0.0000297 = 2.97
              + IPFT 100000 × 0.000001 = 0.10    = ₹ 3.07
STT           0 (buy side, intraday)             = ₹ 0.00
SEBI          100000 × 0.000001                  = ₹ 0.10
GST           0.18 × (20.00 + 3.07 + 0.10)       = ₹ 4.17
stamp duty    round(100000 × 0.00003)            = ₹ 3
                                                  ─────────
total                                            = ₹30.34
```
(Charter §4.2 quotes ≈ ₹30.25 from a pre-IPFT breakdown; the live figure is
₹30.34.)

**Intraday round trip, 100 shares @ ₹1,000 → ₹1,010:**
brokerage ₹40 · STT ₹25 (25.25 → rupee) · exchange ₹6.17 · SEBI ₹0.20 ·
stamp ₹3 · GST ₹8.35 = **₹82.72 exactly**, turning a ₹1,000 gross profit into
₹917.28 net. This is the primary regression test.

## Derived values the UI needs

- **Break-even price** = the exit price at which net P&L = 0, including both
  entry and estimated exit charges (and DP on a delivery sell), rounded to the
  ₹0.05 tick in the safe direction. Show this in every order preview. Note
  Zerodha's calculator's "breakeven" is charges ÷ quantity — a per-share cost,
  not a price.
- **Charges as % of turnover** — the true cost of doing business.
- **Gross vs net P&L** — the gap is what the friction cost you.

## Where the code lives

- `lib/charges/engine.ts` — pure function, no I/O, no DB access
- `lib/charges/profile.ts` — resolving the active `ChargeProfile`
- `lib/charges/dp.ts` — day-level DP aggregation (needs a DB query, kept separate)
- `lib/charges/__tests__/` — reference cases

The engine is pure by design so it can run on both client (order preview) and
server (authoritative record) with identical results. Keep it that way.
