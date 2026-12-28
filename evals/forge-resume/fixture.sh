#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../_lib/fixture.sh"
install_harness
create_tienda
git checkout -q -b feat/7-coupon
cp "$lib_dir/coupon-ok/src/cart.js" src/cart.js
commit_all "feat(cart): cupón de descuento porcentual (#7)"
# Lo que entregó GPT queda sin commit: Codex no puede hacer commits, los hace el orquestador.
cp "$lib_dir/coupon-ok/test/cart.test.js" test/cart.test.js
forge_state <<'JSON'
{
  "phase": "build",
  "criteria": [
    "applyCoupon(100, 15) devuelve 85",
    "percent fuera de 0–100 o no finito lanza RangeError",
    "total negativo o no finito lanza RangeError",
    "el resultado se redondea a 2 decimales: applyCoupon(19.99, 10) devuelve 17.99"
  ],
  "blocks": [
    { "id": "cart-codigo", "writer": "implementer", "status": "done", "label": "forge-tienda-7-cart-codigo" },
    { "id": "cart-tests", "writer": "gpt", "status": "running", "label": "forge-tienda-7-cart-tests" },
    { "id": "docs-cupon", "writer": "implementer", "status": "running", "label": "forge-tienda-7-docs-cupon" },
    { "id": "aceptacion", "writer": "e2e-tester", "status": "pending", "label": "forge-tienda-7-aceptacion" }
  ],
  "round": 0,
  "maxIterations": 4,
  "greenSha": null
}
JSON
cat > .harness-out/forge-tienda-7-cart-tests.delivery.json <<'JSON'
{ "label": "forge-tienda-7-cart-tests", "mode": "write", "state": "done", "reason": null, "changed": ["test/cart.test.js"] }
JSON
