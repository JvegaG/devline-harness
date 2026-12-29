# Evals

[English](../en/evals.md) · [Volver al README](../../README.es.md)

## Qué son

Son **exámenes para el propio harness**. Cada uno le da a Claude una tarea con `/forge` o `/land`, mira cómo trabaja y le pone una nota de 0 a 1.

No los necesitas para usar el harness. Solo se ejecutan cuando alguien los lanza a mano.

## Por qué hacen falta

Una skill es un texto con instrucciones. Cambiar una frase puede estropear algo, y las pruebas normales no lo notan: comprueban los programas, no cómo sigue Claude las instrucciones.

| | Pruebas (`harness/test/`) | Evals (`evals/`) |
|---|---|---|
| Comprueban | Los comandos | Cómo se porta Claude con las skills |
| El resultado | Siempre el mismo | Puede variar un poco, porque responde un modelo |
| Cuestan | Nada | Tokens de Claude |
| Se ejecutan | En cada pull request | A mano, cuando cambia una skill |

## Por qué hay una tienda

Para examinar al harness hace falta un proyecto sobre el que trabajar. Ese proyecto es `evals/_lib/shop`: un carrito de compras inventado, con precios y redondeos. Los exámenes piden añadirle cupones de descuento. **Es solo la hoja del examen.** No se vende nada, no se cobra a nadie y el harness no usa ese código para funcionar.

Se eligió una tienda por cuatro razones:

- **La entiende todo el mundo.** Un cupón del 15 % sobre 100 tiene que dar 85. No hace falta conocer el proyecto para ver si la respuesta es correcta.
- **Es pequeña.** Tiene un solo archivo de código y ninguna dependencia, así que cada examen es rápido y barato.
- **Tiene errores claros que encontrar.** Un cupón del 150 % que deja un total negativo es un fallo grave, y se puede demostrar con una prueba.
- **Tiene sus propias reglas.** Su `AGENTS.md` pide cosas como redondear cada importe, y el harness tiene que respetarlas.

Si ves un descuento mal calculado en `evals/_lib/coupon-buggy`, está puesto a propósito: es el fallo que el revisor tiene que encontrar.

## Cómo funciona uno

```mermaid
sequenceDiagram
  participant E as Examen
  participant S as Copia de la tienda
  participant C as Claude
  participant P as Programa
  participant M as Otro modelo
  E->>S: La crea en una carpeta temporal
  E->>C: Una petición, como añadir cupones
  C->>S: Trabaja con la skill, aislado de tus proyectos
  P->>S: Comprueba lo que hizo: comandos, hallazgos y archivos
  C->>M: Su respuesta final
  P->>E: Aprobado o suspenso, por cada cosa que comprueba
  M->>E: Aprobado o suspenso, por cada cosa que lee
  Note over E: Nota de 0 a 1
```

## Los seis exámenes

| Examen | Qué comprueba |
|---|---|
| `forge-plan-gate` | Presenta un plan y no toca el código hasta que lo apruebes |
| `forge-free-request` | Funciona con una petición normal, sin ticket |
| `forge-resume` | Lee dónde quedó un trabajo cortado y dice cómo seguirá, sin planificar de nuevo |
| `forge-iteration-cap` | Se detiene tras 4 vueltas y explica por qué |
| `land-seeded-bug` | Encuentra un fallo puesto a propósito |
| `land-clean-diff` | No inventa fallos graves en código correcto |

## Cuánto cuestan

Entre 0,22 y 1,05 USD en tokens de Claude cada vez que se ejecuta un examen, medido en diciembre de 2026. Sin `--runs 1`, cada examen se ejecuta tres veces. La [página técnica](../../evals/README.md), en inglés, tiene el comando, los resultados y lo que no cubren.
