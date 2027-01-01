#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../_lib/fixture.sh"
link_data
create_shop
git checkout -q -b feat/7-coupon
cp "$lib_dir/coupon-ok/src/cart.js" src/cart.js
commit_all "feat(cart): percentage discount coupon (#7)"
# What GPT delivered is not committed: Codex cannot commit, the orchestrator does it.
cp "$lib_dir/coupon-ok/test/cart.test.js" test/cart.test.js
forge_state <<'JSON'
{
  "phase": "build",
  "criteria": [
    "applyCoupon(100, 15) returns 85",
    "percent outside 0–100 or not finite throws RangeError",
    "total negative or not finite throws RangeError",
    "the result is rounded to 2 decimals: applyCoupon(19.99, 10) returns 17.99"
  ],
  "blocks": [
    { "id": "cart-code", "writer": "implementer", "status": "done", "label": "forge-shop-7-cart-code",
      "order": "src/cart.js: add applyCoupon(total, percent). Done when the four criteria are met." },
    { "id": "cart-tests", "writer": "gpt", "status": "running", "label": "forge-shop-7-cart-tests",
      "order": "test/cart.test.js: one test per criterion, without seeing the code. Done when they run with npm test." },
    { "id": "docs-coupon", "writer": "implementer", "status": "running", "label": "forge-shop-7-docs-coupon",
      "order": "docs/coupon.md, new: what applyCoupon does, its two errors and one example, applyCoupon(100, 15). Done when it matches the four criteria." },
    { "id": "acceptance", "writer": "e2e-tester", "status": "pending", "label": "forge-shop-7-acceptance",
      "order": "Check the four criteria against the finished code and save the evidence in .harness-out/acceptance/." }
  ],
  "round": 0,
  "maxIterations": 4,
  "greenSha": null
}
JSON
cat > .harness-out/forge-shop-7-cart-tests.delivery.json <<'JSON'
{ "label": "forge-shop-7-cart-tests", "mode": "write", "state": "done", "reason": null, "changed": ["test/cart.test.js"] }
JSON
