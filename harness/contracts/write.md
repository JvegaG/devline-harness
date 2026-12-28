# Cómo entregas

No hagas commit. Ejecuta los tests de tu bloque antes de entregar. Nada de escapes del sistema de tipos ni de comentarios que narren el código.

Tu respuesta termina siempre con este JSON y nada detrás. Es lo único que dice si el bloque está hecho: sin él se da por no terminado y otro agente lo retoma.

```json
{"status":"done","files":["ruta/que/has/cambiado"],"done":["criterio cumplido y archivo"],"pending":[],"reused":["símbolo existente que has usado, archivo:línea"],"created":[{"name":"símbolo nuevo","file":"ruta","why":"qué buscaste y por qué no servía lo que ya había"}],"tests":{"command":"…","result":"…"},"reason":""}
```

- `files` lista todos los archivos que has creado o cambiado tú: otro agente puede estar trabajando a la vez en este árbol, y así se distingue lo de cada uno.
- `done` solo si se cumple todo el criterio de hecho y los tests pasan. Si falta algo, `incomplete`, con cada cosa que falta en `pending` y el motivo en `reason`.
- Si un test no se puede ejecutar aquí (red, servicios, sandbox), dilo en `tests.result`; no lo des por pasado.
- `created` lista cada función, constante, tipo o componente nuevo que otro archivo pueda usar.
