# Zerodha charges page (zerodha.com/charges, Equity tab) — check against the engine

Source: `reference/Zerodha brokerage charges, fees & taxes on trading and
investing.pdf`, printed 15 Sep 2026 22:15. Equity only; F&O, currency and
commodity columns ignored.

**Verdict: every equity rate on the page is what `ZERODHA_DEFAULTS` holds**,
with one presentational difference (the page quotes NSE's exchange rate
with IPFT already folded in) and one typo on the page itself.

## Rate table (page → engine)

| Charge | Page: equity delivery | Page: equity intraday | `lib/charges/defaults.ts` | Match |
|---|---|---|---|---|
| Brokerage | Zero | 0.03 % or ₹20 per executed order, whichever lower | `brokerageDelBps 0`, `brokerageIntraBps 3`, cap `2000` paise | ✅ |
| STT | 0.1 % on buy & sell | 0.025 % on the sell side | `sttDeliveryBps 10`, `sttIntradaySellBps 2.5` | ✅ |
| Transaction charges | NSE 0.00307 %, BSE 0.00375 % | same | NSE `exchTxnNseBps 0.297` **+ `ipftNseBps 0.01`** = 0.307 bps; BSE `0.375` | ✅ — see note 1 |
| GST | 18 % on (brokerage + SEBI + transaction charges) | same | `gstPct 18`, applied to exactly those three lines | ✅ |
| SEBI charges | ₹10 / crore | same | `sebiFeeBps 0.01` | ✅ |
| Stamp charges | 0.015 % (₹1,500/crore) on buy side | 0.003 % (₹300/crore) on buy side | `stampDelBuyBps 1.5`, `stampIntraBuyBps 0.3`, buy only | ✅ |
| DP charges | ₹15.34 per scrip when stocks are sold, irrespective of quantity = ₹3.5 CDSL + ₹9.5 Zerodha + ₹2.34 GST | — | `dpChargePaise 1300` + 18 % GST = ₹15.34, once per ISIN per day, delivery sells | ✅ — see note 2 |

### Note 1 — 0.00307 % is 0.00297 % + IPFT

The page shows one NSE number, 0.00307 %. The calculator's code computes
it as two separately rounded pieces — transaction charge 0.00297 % and
the Investor Protection Fund Trust levy 0.0001 % — and the engine does
the same, because on small trades the two-rounding version differs from
a single 0.307 bps line by a paisa (₹5,000: 0.15 + 0.01 vs 0.15). The
page's own "Charges for IPFT by NSE" paragraph confirms the second
component exists; it prints "₹0.01 per crore", which is a typo for ₹10
per crore — ₹0.01/crore would be 0.0000001 %, and the 0.00307 % headline
only adds up with ₹10/crore.

### Note 2 — DP detail worth knowing

- "Irrespective of quantity" — confirms one charge per scrip per day, not
  per share or per order (Charter §4.3 rule 2; `hasDpBeenChargedToday`).
- ₹0.25 discount on the CDSL fee for female first-holders: ₹3.25 + ₹9.5
  = ₹12.75 + GST ₹2.295 ≈ ₹15.05. Not modelled; `dp_charge_paise` in the
  user's charge profile can be set to 1275 if it ever applies.

## Things on the page the engine does not model — and why

| Item | Page | Status |
|---|---|---|
| Delivery brokerage minimum | "a minimum of ₹0.01 will be charged per contract note" for delivery | Not modelled. One paisa per trading day with any delivery trade. Could be a `brokerage_del_min_per_day_paise = 1` later; immaterial. |
| Debit-balance brokerage | extra ₹20 per executed order when the account is in debit | Charter §4.4 phase 2. A paper account never goes into debit in v0.1. |
| Call & trade / auto square-off | ₹50 per order incl. auto square-off | Charter §4.4 phase 2; `charge_profiles.squareoff_penalty_paise` already exists (₹50, GST to add). |
| BSE group-based transaction rates | A/B and most groups ₹375/crore; **X/XT/Z/ZP ₹10,000/crore; SS/ST ₹1,00,000/crore; M/MT/TS/MS ₹275/crore** | Engine has one BSE rate (₹375/crore). The instrument master (Week 2) will carry the BSE group; T2T/Z scrips are also delivery-only. Decision: v0.1 restricts BSE trading to the ₹375/crore groups, or resolves the rate from the group — recorded in `docs/DECISIONS.md`. |
| Demat AMC | free year 1; ₹300 + GST/yr non-BSDA | Charter §4.4 phase 2. |
| MTF, pledging, payment gateway, delayed payment interest, NRI, 3-in-1 | — | Out of scope for a paper account. |

## Cross-check with the other two sources

| Source | Says | Agrees with engine |
|---|---|---|
| This page (rates) | all seven rates | ✅ |
| Calculator source `brokerage.js` (rounding) | STT and stamp to the rupee; IPFT separate; GST nearest paisa on rounded lines | ✅ — engine built from it |
| Sample contract note (see `sample-contract-note.md`) | same, except stamp duty kept in paise | engine follows the statute and the calculator, not the note's aggregator |

Nothing on this page changes any default. The page is the "what", the
calculator code is the "how", and the two agree.
