# /calibrate: medir la confianza

[English](../en/calibrate.md) · [Volver al README](../../README.es.md)

## Para qué sirve

Responde con datos a «¿cuánto puedo fiarme de este revisor?». [Medir la confianza](medir-la-confianza.md) explica los números.

```mermaid
sequenceDiagram
  actor T as Tú
  participant C as Claude
  participant L as Registro
  participant R as Revisor
  T->>C: sweep
  C->>L: Pull requests mergeados: qué se arregló y qué se escapó
  T->>C: label
  C->>T: Unos pocos hallazgos, con su código
  T->>L: Si el revisor tenía razón
  T->>C: seed
  C->>R: Una rama con fallos conocidos, puestos a propósito
  R->>C: Sus hallazgos, sin saber qué se había puesto
  C->>T: Cuáles coinciden con los fallos puestos
  C->>L: Cuántos encontró
  T->>C: report
  L->>T: Nivel N0, N1 o N2, y qué falta para el siguiente
```

## Cuándo usarla y cuándo no

Una vez por semana, unos cinco minutos. Los primeros días no dice nada útil: necesita hallazgos que medir.

## Ejemplo

```text
/calibrate sweep ~/code/shop
/calibrate label
/calibrate seed ~/code/shop
/calibrate report
```

- **`sweep`** repasa los pull requests mergeados. Marca qué hallazgos se atendieron y propone *escapes*: fallos que pasaron la revisión y se arreglaron en los 7 días siguientes.
- **`label`** te enseña unos pocos hallazgos con el código como estaba. Respondes `valid` (válido), `false` (falso) o `style` (estilo).
- **`seed`** pone fallos conocidos en una rama desechable y cuenta cuántos encuentra el revisor.
- **`report`** enseña la tabla, con la columna «What is missing» (qué falta) para el siguiente nivel.

Sin nada medido todavía, la respuesta real es:

```text
Empty ledger: there are no measurements yet.
```

## Qué te pedirá

- Tus etiquetas. Claude no etiqueta por ti, porque se estaría corrigiendo su propio examen.
- Confirmar cada escape.
- Confirmar qué fallos puestos a propósito se encontraron.

## Qué puede salir mal

| Qué ves | Qué significa | Qué hacer |
|---|---|---|
| «not measured» en la precisión | Has juzgado muy pocos hallazgos | `/calibrate label` |
| `seed` se aplaza | Solo está Claude: pondría y buscaría los fallos la misma familia | Repetirlo cuando haya otro proveedor |
| N0 después de semanas | Faltan fallos puestos a propósito o etiquetas | Mirar «What is missing» |

## Cómo retomarla

Cada respuesta se guarda al momento. Lanza el mismo comando y sigue con lo que falta.
