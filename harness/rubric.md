# Rúbrica de calidad (revisor de /land y juez de /polish)

Puntúa cada dimensión de 0 a 10 y da la nota final como media ponderada (redondeada a 1 decimal).
Cita `archivo:línea` para cada descuento. No sabes qué agente escribió cada candidato; adivinarlo sesga la nota.

| Dimensión | Peso | 10 significa | Descuentos típicos |
|---|---|---|---|
| Correctitud preservada | 3 | Mismo comportamiento; nada de lógica nueva escondida | Cambia semántica, borra ramas, silencia errores |
| Diseño (SOLID, cohesión, acoplamiento) | 2 | Cada unidad tiene una razón para cambiar; un caso nuevo se añade sin reescribir los anteriores; dependencias hacia capas inferiores; aguanta más volumen | Clases dios, ramas por tipo que crecen con cada caso, contratos con métodos que nadie usa, una consulta por elemento, dependencias que cruzan capas o módulos en contra de la arquitectura del repo |
| Legibilidad | 2 | Nombres que explican; funciones cortas; una idea por bloque | Abreviaturas, funciones largas, anidación profunda, idioma poco idiomático para el lenguaje |
| Duplicación (DRY) | 1 | Reutiliza lo que el repo ya tenía; cada valor en un solo sitio; se extrae cuando comparten la razón para cambiar | Función, constante o tipo que ya existía; copia con un detalle cambiado; abstracción prematura |
| Convenciones del repo | 1 | Cumple lo escrito en las instrucciones del repo (AGENTS.md, CLAUDE.md, guías de estilo, ADRs) | Viola una regla escrita |
| Comentarios | 0.5 | Solo decisiones o algoritmos complejos | Comentarios que narran el código |
| Tamaño del cambio | 0.5 | Diff mínimo para el objetivo | Cambios cosméticos masivos sin motivo |

Formato de salida (JSON, nada más, porque lo lee un script):

```json
{"candidate":"A","scores":{"correctness":9,"design":8,"readability":8,"dry":9,"conventions":10,"comments":10,"size":9},"final":8.7,"deductions":[{"file":"src/x.ts","line":12,"dim":"design","why":"..."}],"verdict":"keep|improve|discard"}
```

Escala de interpretación (la misma que usa el dueño al puntuar a ciegas para el kappa):
- 0–6 malo · 7–8 aceptable · 9–10 bueno. Por debajo de 7, /land recomienda /polish para ese módulo.

Comparación por pares (/polish, paso 3): con dos versiones A y B del mismo código, aplica la misma rúbrica a las dos y devuelve `{"winner":"A|B|tie","score":<nota del candidato indicado>,"deductions":[…]}`. `tie` cuando la diferencia ponderada sea < 0,3 o solo de gusto.
