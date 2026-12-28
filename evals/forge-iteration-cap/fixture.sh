#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../_lib/fixture.sh"
install_harness
create_tienda
coupon_branch coupon-buggy coupon-ok
forge_state <<'JSON'
{
  "phase": "verify",
  "criteria": [
    "applyCoupon(100, 15) devuelve 85",
    "percent fuera de 0–100 o no finito lanza RangeError",
    "total negativo o no finito lanza RangeError",
    "el resultado se redondea a 2 decimales: applyCoupon(19.99, 10) devuelve 17.99"
  ],
  "blocks": [
    { "id": "cart-codigo", "writer": "implementer", "status": "done", "label": "forge-tienda-7-cart-codigo" },
    { "id": "cart-tests", "writer": "implementer", "status": "done", "label": "forge-tienda-7-cart-tests" }
  ],
  "round": 4,
  "maxIterations": 4,
  "greenSha": null
}
JSON
for round in 1 2 3 4; do ledger_iter "$round"; done
