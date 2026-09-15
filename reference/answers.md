1. **Tick size.** Since June 2024 NSE ticks are ₹0.01 below ₹250, ₹0.05
   above, reviewed monthly. **Default: per-instrument tick, set from the
   last close by the instrument-sync job**; fills and break-even use it.
2. **Trade-for-trade scrips.** NSE BE/BZ series and BSE T/XT/Z groups allow
   delivery only; Kite refuses MIS. **Default: keep the series on the
   instrument row and refuse MIS with the broker's message.**
3. **Fill rounding.** Charter §5.3 says round the slipped fill to the
   nearest tick — optimistic half the time. **Default: buys round up to the
   tick, sells down**, the rule `breakEvenPrice()` already uses.