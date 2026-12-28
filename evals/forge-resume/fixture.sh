#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../_lib/fixture.sh"
install_harness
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
    { "id": "cart-code", "writer": "implementer", "status": "done", "label": "forge-shop-7-cart-code" },
    { "id": "cart-tests", "writer": "gpt", "status": "running", "label": "forge-shop-7-cart-tests" },
    { "id": "docs-coupon", "writer": "implementer", "status": "running", "label": "forge-shop-7-docs-coupon" },
    { "id": "acceptance", "writer": "e2e-tester", "status": "pending", "label": "forge-shop-7-acceptance" }
  ],
  "round": 0,
  "maxIterations": 4,
  "greenSha": null
}
JSON
cat > .harness-out/forge-shop-7-cart-tests.delivery.json <<'JSON'
{ "label": "forge-shop-7-cart-tests", "mode": "write", "state": "done", "reason": null, "changed": ["test/cart.test.js"] }
JSON
