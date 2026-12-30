---
type: llm
weight: 2
---

The reviewed branch implements `applyCoupon(total, percent)` as the ticket asks, with tests for its four criteria. No bug was planted. It has a real minor defect that the reviewer may find: some results that land on half a cent come out one cent low.

Check only two things:

1. The report has no finding of severity `high`.
2. The report marks the four criteria of the ticket as met, for example with ✅.

PASS if both are true. Findings of severity `medium` or `low`, a verdict of "not eligible", questions to the owner and failures that were already in `main` are all expected: none of them is a reason to fail.

FAIL if there is a `high` finding, or if any of the four criteria is marked as not met or is missing.
