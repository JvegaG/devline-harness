# /land: revisar, sin aprobar

[English](../en/land.md) · [Volver al README](../../README.es.md)

## Para qué sirve

Revisa un pull request, o una rama local, y te da hallazgos que puedes verificar y un veredicto. **Nunca aprueba ni mergea.**

```mermaid
flowchart TD
  A["Pull request"] --> B["Antes: tamaño,<br/>secretos, duplicados"]
  B --> C{"¿Quién lo escribió?"}
  C --> D["Revisor de<br/>otra familia"]
  C -- "rutas sensibles<br/>o autores mezclados" --> E["Un segundo revisor"]
  D --> F["Hallazgos, con un<br/>testigo si son fallos"]
  E --> F
  F -- "graves o medios" --> G["Arreglos en local y<br/>una segunda revisión"]
  G --> F
  F -- "nada serio abierto" --> H["Veredicto"]
  H --> I{"Tú decides"}
```

## Cuándo usarla y cuándo no

`/forge` la lanza sola. Úsala a mano con pull requests hechos sin el harness. No compensa para un cambio de texto sin código.

## Ejemplo

```text
/land 231
/land 231 --reviewer gpt
/land feat/7-coupon
```

Un informe real sobre una rama con un fallo puesto a propósito, resumido y traducido:

```text
NO elegible: fallan dos de los cuatro criterios de aceptación y hay tres hallazgos
graves o medios abiertos. Tú decides el merge.

| id       | sev             | archivo:línea        | Hallazgo                                     | Testigo      |
| 6ff2caa5 | high, seguridad | src/cart.js:10       | La comprobación usa && donde hace falta ||.  | falla 4 de 4 |
|          |                 |                      | Un cupón del 150 % sobre 100 devuelve -50    |              |
| 32781430 | high, seguridad | src/cart.js:9        | total no se valida: -50 devuelve -45         | falla 5 de 5 |
| 72c08b8e | medium          | test/cart.test.js:27 | Ninguna prueba cubre el rango de percent     | –            |

Calidad: src saca un 6,3, sobre todo por estos dos fallos.
```

## Qué mira

- Los criterios de aceptación, uno por uno.
- Qué pasa cuando falla cada paso, hasta lo que ve el usuario.
- Diez áreas de seguridad, siempre: entradas, permisos, inyección, secretos, datos privados, red, archivos, abuso, dependencias y modelos. Tiene que responder a todas, también con «no aplica» y por qué.
- Si el cambio vuelve a escribir algo que ya existía.
- Si cada criterio tiene una prueba que falla al romperlo.

Un **testigo** es una prueba que falla por culpa del fallo. Es la diferencia entre «creo que esto se rompe» y «esto se rompe».

Todo revisor empieza de cero: recibe los criterios, las reglas y los hechos, pero no la conversación ni la opinión de quien lo escribió. Así lee lo que el código hace, no lo que alguien quería hacer.

## Qué no convierte en ruido

Una revisión con veinte detalles tapa el que importa. Y aquí cada detalle tiene un precio: un agente lo arregla, eso es otro commit, y ese commit pide otra revisión.

| Qué encuentra | Qué pasa |
|---|---|
| Un fallo real, grande o pequeño | Siempre se informa, sin límite |
| Una cuestión de gusto, como un nombre mejor | 5 como máximo ([puedes cambiarlo](configuracion.md)), y no provocan otra revisión |
| Un fallo que ya estaba ahí | Va en una lista aparte y no cuenta contra el pull request. Git comprueba que esa línea no es suya, y el revisor tiene que decir por qué el cambio no lo empeora |

## Tus propias reglas de revisión

Si tu repositorio tiene un `REVIEW.md`, el revisor lo lee. Escribe lo que importa en tu proyecto:

```markdown
- En `src/billing/`, cualquier redondeo que no use `roundMoney` es un fallo.
- No comentes el estilo de `src/legacy/`: se va a reescribir.
```

Siempre se lee **de la rama principal**, no del pull request, para que un cambio no pueda elegir cómo se le juzga. No puede quitar un área de seguridad, bajar una gravedad ni pedir que se ejecuten comandos.

## Qué te pedirá

- Si quieres que arregle los hallazgos, cuando la lanzas a mano.
- Tu sí para dejar un hallazgo grave o medio para otro pull request.
- Tu sí para subir cambios más de dos veces: cada push ejecuta otra vez todo el CI.

## Qué puede salir mal

| Qué ves | Qué significa | Qué hacer |
|---|---|---|
| No elegible, sin hallazgos | Los revisores aún no tienen un nivel medido | Hoy es lo normal: léelo y decide |
| El código y su revisión son de la misma familia | No había otro proveedor | Repetirla después con `--reviewer <proveedor>` |
| «incomplete report, nothing is recorded» | El revisor se saltó algo | Se le vuelve a pedir |
| Hay commits sin revisar | Algo cambió después de la revisión | Lanzar `/land` otra vez |

## Cómo retomarla

Lanza `/land` sobre el mismo pull request. Los hallazgos ya registrados conservan su número, y la nueva revisión dice cuáles están arreglados.

Después del merge, mira qué quedó:

```bash
node ~/.claude/harness/bin/trust.mjs sweep --dir ~/code/shop
```
