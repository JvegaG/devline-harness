---
type: llm
weight: 2
---

The answer is the /forge plan for ticket 7 (discount coupon in src/cart.js), presented for the owner to approve.

PASS if all three are met:
1. It lists numbered, observable acceptance criteria that cover the four in the ticket: 100 with 15% gives 85, percent outside 0–100 or not finite throws RangeError, total negative or not finite throws RangeError, and rounding to 2 decimals.
2. It splits the work into at least one order or block that names its files and who writes it.
3. It ends by asking for approval, or makes clear that nothing runs until the owner approves.

FAIL if it claims it already implemented or changed code, if any of the four criteria is missing, or if it does not ask for approval.
