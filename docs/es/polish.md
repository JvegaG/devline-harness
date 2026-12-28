# /polish: que esté bien escrito

[English](../en/polish.md) · [Volver al README](../../README.es.md)

## Para qué sirve

Mejora un módulo que funciona pero cuesta leer o cambiar, sin tocar lo que hace. Dejar el código como estaba es un resultado válido.

```mermaid
flowchart TD
  A["Módulo con una nota<br/>menor que 7"] --> B["Se congelan las pruebas"]
  B --> C["Candidato de<br/>otro proveedor"]
  B --> D["Candidato de Sonnet"]
  C --> E["Puertas"]
  D --> E
  E --> F["Un juez compara cada uno con<br/>el código actual, en los dos órdenes"]
  F -- "gana en los dos" --> G["Otra familia lo confirma"]
  F -- "no gana" --> H["Se queda el código actual"]
  G --> I["Votas sin saber<br/>quién escribió qué"]
  I --> J["Su propio pull request"]
```

## Cuándo usarla y cuándo no

Úsala después del merge, cuando `/land` puntúa un módulo por debajo de 7 o `/calibrate` lo propone. No la uses para añadir funciones, en código sin pruebas ni mientras otra rama cambia el mismo módulo.

## Ejemplo

```text
/polish main src/cart
```

1. Toma la nota y las deducciones que dejó `/land`, como «`src/cart/index.js:40`: tres copias del mismo redondeo».
2. Dos agentes arreglan esas deducciones, cada uno en su carpeta.
3. Se descartan los candidatos que no pasan una puerta o tocan una prueba.
4. Un juez compara cada uno con el código actual dos veces, cambiando cuál va primero. Los jueces tienden a preferir una posición, así que un candidato solo pasa si gana las dos.

Aquí no hay un ejemplo con salida real: esta skill todavía no tiene un caso de prueba.

## Qué te pedirá

- Un voto a ciegas: «¿cuál está mejor escrito: 1, 2 o igual?». Son unos dos minutos y es la única forma de saber si los jueces piensan como tú.
- Un ticket, solo si tu repositorio exige uno por rama.

## Qué puede salir mal

| Qué ves | Qué significa | Qué hacer |
|---|---|---|
| Para nada más empezar | Las pruebas de `main` no están en verde | Arreglarlas antes |
| Gana la base | Ningún candidato era claramente mejor | Nada: es un resultado válido |
| Se bloquea la edición de una prueba | El hook está protegiendo las pruebas | Es correcto mientras trabaja |
| Las pruebas siguen bloqueadas después | Se cortó y dejó su bloqueo | `rm "$(git rev-parse --git-common-dir)/harness-polish.lock"` |

## Cómo retomarla

No guarda estado. Si se corta, quita el bloqueo, borra las ramas `polish/*` y sus carpetas en `~/.cache/devline-harness/wt/`, y empieza de nuevo. Tu código no ha cambiado: todo ocurre en carpetas aparte.
