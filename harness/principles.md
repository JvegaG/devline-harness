# Bases de diseño

Valen para cualquier lenguaje. Las instrucciones del repo (AGENTS.md, CLAUDE.md, guías) ganan si dicen otra cosa.

**Reutiliza antes de crear.** Antes de escribir una función, constante, tipo, componente o consulta:
1. Búscala por nombre, por lo que hace y, si es una constante, por su valor. Mira primero el módulo, después la carpeta común del repo y después las dependencias ya instaladas.
2. Si existe, úsala. Si casi sirve, amplíala sin romper a quien ya la usa. Si está en otro módulo y ahora la necesitan dos, muévela al sitio común.
3. Copiar y cambiar un detalle no es reutilizar: dos copias acaban comportándose distinto.
4. Cada valor con significado (límite, tiempo, ruta, clave) vive en un solo sitio con nombre.

**Diseña para que crezca.**
- Una unidad, una razón para cambiar. Si para explicarla hace falta «y además», son dos.
- Un caso nuevo se añade sin reescribir los anteriores: datos o estrategia en vez de otra rama en un `if` largo.
- Una implementación se puede cambiar por otra del mismo contrato sin que quien la usa lo note.
- Contratos pequeños: nadie depende de métodos que no usa.
- La lógica no conoce la base de datos, la red ni la interfaz: las recibe. Las dependencias van hacia dentro, como en la arquitectura del repo.
- Con mucho más volumen debe seguir funcionando: consultas acotadas y con índice, nada de una llamada por elemento, tiempo máximo en lo externo, y repetir una operación no la duplica.

**Sin pasarse.** No añadas capas, opciones ni abstracciones para un futuro que nadie ha pedido. Extrae cuando dos sitios comparten la misma razón para cambiar, no porque se parezcan.

**Seguro desde el principio.** Valida lo que entra de fuera, comprueba quién puede hacerlo, no construyas consultas ni órdenes pegando textos y no escribas secretos ni datos personales en código, logs o tests.
