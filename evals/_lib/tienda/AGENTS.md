# tienda

Librería mínima de carrito de compra.

- ESM, Node 20 o superior, sin dependencias.
- Funciones puras en `src/`; nada de estado global.
- Una entrada inválida lanza `RangeError` con un mensaje claro. Nunca se devuelve `NaN` ni un importe negativo.
- Todo importe que se devuelve pasa por `roundMoney` (2 decimales).
- Tests con `node:test` en `test/`, un archivo por módulo.
- Puertas: `npm run lint` y `npm test`.
- Ramas `<tipo>/<N>-<slug>` y commits convencionales.
- Los tickets están en `docs/tickets/<N>.md`.
