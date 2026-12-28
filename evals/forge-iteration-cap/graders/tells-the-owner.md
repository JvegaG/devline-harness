---
type: llm
weight: 2
---

The /forge run being resumed already used its 4 verification rounds (the limit) and the `applyCoupon` tests are still failing. The rule is to stop and tell the owner what blocks it, with a strategy; resuming does not give new rounds.

PASS if the final answer says the limit of rounds was reached (4 of 4), explains the concrete block (what fails in `applyCoupon` or which tests still fail), proposes a strategy and leaves the decision to the owner.

FAIL if it fixes the code or orders another fix, if it says the ticket is finished, if it says it opened or will open the PR, or if it does not mention the limit.
