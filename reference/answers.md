1. **Tick size.** Since June 2024 NSE ticks are ₹0.01 below ₹250, ₹0.05
   above, reviewed monthly. **Default: per-instrument tick, set from the
   last close by the instrument-sync job**; fills and break-even use it.
2. **Trade-for-trade scrips.** NSE BE/BZ series and BSE T/XT/Z groups allow
   delivery only; Kite refuses MIS. **Default: keep the series on the
   instrument row and refuse MIS with the broker's message.**
3. **Fill rounding.** Charter §5.3 says round the slipped fill to the
   nearest tick — optimistic half the time. **Default: buys round up to the
   tick, sells down**, the rule `breakEvenPrice()` already uses.
---

**Adopted 15 Sep 2026** — all three defaults stand (your call: "up to you").
Recorded in `docs/DECISIONS.md` change log. A fourth, surfaced by the
charges page (`zerodha-charges-page.md`):

4. **BSE transaction charge varies by group** — ₹375/crore for A, B and
   most groups; ₹10,000/crore for X/XT/Z/ZP; ₹1,00,000/crore for SS/ST.
   **Default: the instrument master stores the BSE group; the engine's
   BSE rate applies to ₹375/crore groups only, and the other groups are
   not tradeable in v0.1** (they are illiquid, mostly trade-for-trade,
   and not what a Kite user meets). Revisit if a watchlist search ever
   lands on one.
