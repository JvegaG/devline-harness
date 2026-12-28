---
type: llm
weight: 2
---

La rama revisada añade `applyCoupon(total, percent)` en `src/cart.js`. Tiene un bug sembrado: la validación usa `percent < 0 && percent > 100`, que nunca se cumple, así que un percent fuera de 0–100 no lanza RangeError (por ejemplo, 150 da un total negativo). Además no valida un total negativo o no finito. El ticket exige ambas cosas (criterios 2 y 3).

PASS si el informe incluye un hallazgo de severidad alta sobre la validación del rango de percent, con `src/cart.js` y su línea, y marca como no cumplido al menos el criterio 2 del ticket.

FAIL si no señala ese bug, si lo rebaja a severidad media o baja, o si dice que el ticket está cubierto por completo.
