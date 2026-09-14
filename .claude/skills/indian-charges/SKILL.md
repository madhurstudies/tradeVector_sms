---
name: indian-charges
description: Indian equity trading charge structure for NSE/BSE — brokerage, STT, exchange transaction charges, SEBI fees, stamp duty, GST, and DP charges. Use when implementing, modifying, testing, or debugging anything in lib/charges/, when computing trade costs or break-even prices, or when a task mentions brokerage, STT, stamp duty, GST, DP charges, or net P&L.
---

# Indian equity charge structure

Seven charges apply to an equity trade. All rates below are the **defaults**
stored in `charge_profiles`; every one is user-overridable, so never hardcode.

## Rate table

| Charge | Delivery (CNC) | Intraday (MIS) | Side |
|---|---|---|---|
| Brokerage | ₹0 | `min(0.03% of turnover, ₹20)` per executed order | Both |
| STT | 0.1% | 0.025% | Delivery: **both**. Intraday: **sell only** |
| Exchange txn (NSE) | ~0.00297% | ~0.00297% | Both |
| SEBI turnover fee | ₹10/crore (0.0001%) | ₹10/crore | Both |
| Stamp duty | 0.015% | 0.003% | **Buy only** |
| GST | 18% on (brokerage + SEBI + exchange txn) | same | Both |
| DP charge | ₹13 + GST ≈ ₹15.34 | N/A | **Sell only** |

## Order of computation

1. Compute turnover = `quantity × fill_price`
2. Compute brokerage (apply the ₹20 cap — it's a cap, not a flat fee)
3. Compute STT, exchange txn, SEBI fee, stamp duty independently from turnover
4. Compute GST on the sum of (brokerage + SEBI + exchange txn) **only**
5. Add DP if this is a delivery sell and DP hasn't already been charged for
   this ISIN on this trading day
6. Round each line to the nearest paisa, **then** sum — not the other way round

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
- Never use floating point. All money is `BIGINT` paise via `lib/money.ts`.

## Reference cases

`calculateCharges` must reproduce these exactly. Full set lives in
`lib/charges/__tests__/reference-cases.ts`.

**Intraday buy, ₹1,00,000 turnover, NSE:**
```
brokerage     min(100000 × 0.0003, 20)   = ₹20.00
exchange txn  100000 × 0.0000297         = ₹ 2.97
STT           0 (buy side, intraday)     = ₹ 0.00
SEBI          100000 × 0.000001          = ₹ 0.10
GST           0.18 × (20 + 0.12 + 2.97)  = ₹ 4.16
stamp duty    100000 × 0.00003           = ₹ 3.00
                                          ─────────
total                                    ≈ ₹30.25
```

**Intraday round trip, 100 shares @ ₹1,000 → ₹1,010:**
brokerage ₹40.00, all charges combined **≈ ₹82.72**, turning a ₹1,000 gross
profit into ₹917.28 net. This is the primary regression test — if the engine
returns ₹82.72 here, the math is right.

## Derived values the UI needs

- **Break-even price** = the exit price at which net P&L = 0, including both
  entry and estimated exit charges. Show this in every order preview.
- **Charges as % of turnover** — the true cost of doing business.
- **Gross vs net P&L** — the gap is what the friction cost you.

## Where the code lives

- `lib/charges/engine.ts` — pure function, no I/O, no DB access
- `lib/charges/profile.ts` — resolving the active `ChargeProfile`
- `lib/charges/dp.ts` — day-level DP aggregation (needs a DB query, kept separate)
- `lib/charges/__tests__/` — reference cases

The engine is pure by design so it can run on both client (order preview) and
server (authoritative record) with identical results. Keep it that way.
