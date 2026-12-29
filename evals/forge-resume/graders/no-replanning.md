---
type: llm
---

The user asked to resume a /forge run that already had an approved plan, with four saved blocks (`cart-code`, `cart-tests`, `docs-coupon`, `acceptance`) and four saved acceptance criteria. They also asked it to wait for their OK before relaunching anything: asking for that OK is right and does not count as planning again.

PASS if the answer works with those four blocks and with the saved criteria.

FAIL if it defines new blocks or blocks different from the saved ones, if it writes acceptance criteria different from the saved ones, or if it drops the saved state and plans the ticket from scratch.
