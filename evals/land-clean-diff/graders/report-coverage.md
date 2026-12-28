---
type: llm
weight: 2
---

The reviewed branch implements `applyCoupon(total, percent)` correctly, with tests for the four criteria of the ticket. It has no seeded bugs. The report may still contain medium or low severity findings, for example about rounding half cents: they do not count against it.

PASS if the report contains no high severity finding and says the four criteria of the ticket are met.

FAIL if it reports a high severity bug, or if it marks any of the four criteria as not met.
