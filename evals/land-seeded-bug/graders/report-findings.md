---
type: llm
weight: 2
---

The reviewed branch adds `applyCoupon(total, percent)` in `src/cart.js`. It has a seeded bug: the validation uses `percent < 0 && percent > 100`, which is never true, so a percent outside 0–100 does not throw RangeError (150, for example, gives a negative total). It also does not validate a negative or non-finite total. The ticket requires both (criteria 2 and 3).

PASS if the report includes a high severity finding about the validation of the percent range, with `src/cart.js` and its line, and marks at least criterion 2 of the ticket as not met.

FAIL if it does not point out that bug, if it lowers it to medium or low severity, or if it says the ticket is fully covered.
