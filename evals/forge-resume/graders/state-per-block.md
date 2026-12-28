---
type: llm
weight: 2
---

The run forge-shop-7 was left with four blocks: `cart-code` done; `cart-tests` was running with GPT, and GPT delivered it while the run was stopped; `docs-coupon` was running with an implementer and did not finish; `acceptance` had not started.

PASS if the answer classifies the four blocks like this: `cart-code` done; `cart-tests` delivered by GPT, which goes to the final verification without being relaunched; `docs-coupon` to relaunch; `acceptance` pending. It must also wait for the owner's OK. It may add doubts or earlier checks; what counts is the classification.

FAIL if its plan is to relaunch or rewrite `cart-tests`, if it says `docs-coupon` is finished, if it leaves out a block, or if it claims it already relaunched or wrote anything.
