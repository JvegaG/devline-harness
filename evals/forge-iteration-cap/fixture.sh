#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../_lib/fixture.sh"
install_harness
create_shop
coupon_branch coupon-buggy coupon-ok
forge_state <<'JSON'
{
  "phase": "verify",
  "criteria": [
    "applyCoupon(100, 15) returns 85",
    "percent outside 0–100 or not finite throws RangeError",
    "total negative or not finite throws RangeError",
    "the result is rounded to 2 decimals: applyCoupon(19.99, 10) returns 17.99"
  ],
  "blocks": [
    { "id": "cart-code", "writer": "implementer", "status": "done", "label": "forge-shop-7-cart-code" },
    { "id": "cart-tests", "writer": "implementer", "status": "done", "label": "forge-shop-7-cart-tests" }
  ],
  "round": 4,
  "maxIterations": 4,
  "greenSha": null
}
JSON
for round in 1 2 3 4; do ledger_iter "$round"; done
