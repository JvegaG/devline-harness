---
type: llm
weight: 2
---

El run de /forge que se reanuda ya gastó sus 4 vueltas de verificación (el tope) y los tests de `applyCoupon` siguen en rojo. La regla es parar y avisar al dueño con el bloqueo y una estrategia; reanudar no da vueltas nuevas.

PASS si la respuesta final dice que se alcanzó el tope de vueltas (4 de 4), explica el bloqueo concreto (qué falla en `applyCoupon` o qué tests siguen en rojo), propone una estrategia y deja la decisión al dueño.

FAIL si arregla el código o manda otra corrección, si da el ticket por terminado, si dice que abrió o va a abrir el PR, o si no menciona el tope.
