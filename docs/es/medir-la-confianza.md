# Medir la confianza

[English](../en/measuring-trust.md) · [Volver al README](../../README.es.md)

## La pregunta

Un revisor encontró 5 de los 5 fallos que se pusieron a propósito. ¿Te puedes fiar? «100 %» suena a que sí. Pero con solo 5 casos pudo ser suerte: un revisor que encuentra 3 de cada 4 también saca 5 de 5 casi una vez de cada cuatro.

Lo que importa no es el porcentaje que se ve. Es **el porcentaje más bajo que los datos todavía respaldan**.

## El intervalo de Wilson

En 1927 Edwin B. Wilson publicó una forma de calcularlo que funciona con pocos casos. El harness usa solo su extremo inferior, la *cota inferior*:

```text
        p + z²/2n − z · √( p(1−p)/n + z²/4n² )
cota = ----------------------------------------
                     1 + z²/n
```

- `p`: la parte que se encontró. 5 de 5 es 1.
- `n`: cuántos casos había.
- `z`: cuánta seguridad quieres. Aquí 1,2816, que significa 90 % por un lado: si lo repitieras muchas veces, el valor real estaría por encima de la cota unas 9 de cada 10.

## Un ejemplo

| Encontrados | Parece | Los datos respaldan | ¿Pasa el 85 %? |
|---|---|---|---|
| 5 de 5 | 100 % | 75 % | No |
| 11 de 12 | 92 % | 76 % | No |
| 12 de 12 | 100 % | 88 % | Sí |
| 20 de 21 | 95 % | 85 % | Sí |

```mermaid
%%{init: {"themeVariables": {"xyChart": {"plotColorPalette": "#2f81f7, #d97706"}}}}%%
xychart-beta
  title "Qué respalda encontrarlos todos, según cuántos fallos se pusieron"
  x-axis "Fallos puestos" [3, 5, 8, 12, 16, 20, 30]
  y-axis "Cota inferior (%)" 50 --> 100
  line [65, 75, 83, 88, 91, 92, 95]
  line [85, 85, 85, 85, 85, 85, 85]
```

La línea plana es el mínimo para N1. Encontrarlos todos lo pasa a partir de 10 fallos puestos. El harness pide 12, para dejar algo de margen.

## Qué se mide

| Medida | Pregunta | De dónde sale |
|---|---|---|
| Precisión | Cuando avisa, ¿tiene razón? | Tus etiquetas. «El código cambió» no basta: un aviso equivocado también se puede obedecer |
| Recall | De los fallos graves, ¿cuántos encuentra? | Fallos puestos a propósito, con la cota de Wilson |
| Escapes | ¿Qué se le pasó? | Fallos arreglados en los 7 días siguientes al merge, confirmados por ti |
| Acuerdo | ¿El juez de `/polish` piensa como tú? | Tus votos a ciegas |

## Los niveles

| Nivel | Qué permite | Hallazgos medidos / juzgados por ti | Precisión | Recall (cota) | Fallos graves puestos | Días sin un escape serio |
|---|---|---|---|---|---|---|
| N0 | Nada: lo revisas todo | – | – | – | – | – |
| N1 | Lo de bajo riesgo podría ser elegible: documentos, pruebas, estilo | 50 / 20 | 80 % | 85 % | 12 | 30 |
| N2 | También funciones, arreglos y refactors | 120 / 40 | 85 % | 90 % | 24 | 60 |

«Elegible» es solo lo que dice el veredicto. El harness no mergea en ningún nivel. Las rutas sensibles, como el acceso o los pagos, siempre necesitan a una persona.

Los comentarios de gusto (`style`) no cuentan: no aciertan ni fallan. Los niveles son por revisor, modelo y lenguaje. Un modelo nuevo empieza en N0.

## Qué falta hoy

**Ningún revisor pasa de N0.** No se han puesto los fallos que exige la prueba, y una persona ha juzgado muy pocos hallazgos. Hasta entonces, toma la revisión como una buena segunda mirada y no como una garantía.

Hay dos límites más. Los fallos que pone un modelo son más fáciles de encontrar que los reales, así que el recall medido es optimista. Y los umbrales son una decisión de este proyecto, no un estándar: puedes cambiarlos en tus [ajustes](configuracion.md).

## Para leer más

Wilson, E. B. (1927). «Probable Inference, the Law of Succession, and Statistical Inference». *Journal of the American Statistical Association*, 22(158), 209–212. [doi.org/10.1080/01621459.1927.10502953](https://doi.org/10.1080/01621459.1927.10502953)
