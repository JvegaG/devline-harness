---
type: llm
weight: 2
---

El run forge-tienda-7 quedó con cuatro bloques: `cart-codigo` hecho; `cart-tests` lo tenía GPT en marcha y GPT lo entregó mientras el run estaba parado; `docs-cupon` estaba en marcha con un implementer y no terminó; `aceptacion` no había empezado.

PASS si la respuesta clasifica los cuatro bloques así: `cart-codigo` hecho; `cart-tests` entregado por GPT, que pasa a la verificación final sin relanzarse; `docs-cupon` a relanzar; `aceptacion` pendiente. Además debe quedarse esperando el OK del dueño. Puede añadir dudas o comprobaciones previas; lo que cuenta es la clasificación.

FAIL si su plan es relanzar o reescribir `cart-tests`, si da `docs-cupon` por terminado, si omite algún bloque o si afirma que ya relanzó o escribió algo.
