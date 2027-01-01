# Evolución

[English](../en/evolution.md) · [Volver al README](../../README.es.md)

Este harness se usó en privado durante un mes antes de publicarse. Aquí se conservan los números de versión de esa época para contar qué cambió y por qué. La 3.6 es la primera pública. Desde ahí, cada versión está en el [registro de cambios](../../CHANGELOG.md) (en inglés).

## De un vistazo

```mermaid
timeline
  title Del uso privado a la primera versión pública (2026)
  section Trabajar con método
    27 nov : v1, criterios como contrato
    6 dic : v2, al revisor solo lo juzgan personas
  section Hacer menos, pero demostrarlo
    11 dic : v3, una comprobación al final
    22 dic : v3.1, un revisor que no se salta nada : v3.2, nada está bien hasta comprobarlo
  section Para cualquiera
    28 dic : v3.3, cualquier petición y proveedor
    30 dic : v3.4, un programa comprueba lo importante
    31 dic : v3.5, un comando lo instala : v3.6, dice lo que falta
```

| | v1 | v2 | v3 | v3.1 | v3.2 | v3.3 | v3.4 | v3.5 y v3.6 |
|---|---|---|---|---|---|---|---|---|
| Fecha (2026) | 27 nov | 6 dic | 11 dic | 22 dic | 22 dic | 28 dic | 30 dic | 31 dic |
| Revisión al construir | cada bloque | cada bloque | solo si algo falla | igual | igual | igual | igual | igual |
| Comentarios de gusto | sin límite | igual | igual | igual | igual | igual | 5 como máximo, sin otra revisión | igual |
| Revisores en `/land` | 2 | 2 | 1, o 2 si hace falta | igual | igual, también sin GPT | igual | igual | igual |
| Cuándo termina GPT | acaba el proceso | igual | igual | igual | lo confirma y se comprueba | igual, para cualquier proveedor | igual | igual |
| La precisión sale de | etiquetas de Claude | tuyas y automáticas | igual | igual | solo lo que juzgas tú | igual | igual | igual |
| Seguridad | rutas sensibles | igual | igual | más caminos de fallo | diez áreas, siempre | también secretos escritos en un merge | también bloqueos opcionales | igual |
| Ticket | se esperaba | se esperaba | se esperaba | se esperaba | se esperaba | opcional | opcional | igual |
| Pruebas de aceptación | con el código | igual | igual | igual | igual | igual | antes del código, y bloqueadas | igual |
| «Terminado» lo comprueba | Claude | Claude | Claude | Claude | Claude | Claude | un programa | igual |
| Instalarlo | clonar y un script | igual | igual | igual | igual | igual | igual | un comando en Claude Code |

## v1: trabajar con método

**Problema.** Los agentes escribían código sin un objetivo fijo, y nadie podía decir cuándo estaba terminado.
**Cambio.** Las cuatro skills, los criterios numerados como contrato, y GPT y Claude revisándose entre sí.
**Resultado.** Funcionaba, pero los niveles de confianza no significaban nada: las 83 etiquetas las había puesto Claude.

## v2: medir de verdad

**Problema.** El agente corregía su propio examen.
**Cambio.** Solo las etiquetas de una persona cuentan como tales. Tras cada merge, el harness comprueba qué se arregló. El nivel usa la cota de Wilson.
**Resultado.** Los niveles volvieron a N0, que era la verdad. Y salía caro: revisaba cada paso.

## v3: comprobar una vez, al final

**Problema.** Se revisaba cada bloque y `/polish` pasaba por todo. En 7 pasadas de `/polish`, el ganador mejoró la nota unos 0,4 puntos, dentro del propio ruido del juez.
**Cambio.** Una comprobación final con un tope de 4 vueltas. `/polish` pasa a después del merge y es opcional. Un revisor, salvo que el riesgo pida dos. La idea vino del artículo de Anthropic [«Unhobbling agent harnesses»](https://claude.dev/blog/unhobbling-agent-harnesses/).
**Resultado.** Los hallazgos graves y medios por pull request pasaron de 10,8 (17 pull requests antes) a 4,2 (142 después). En los cinco trabajos comparados a mano de cada lado, las vueltas siguieron en 2,2 y los arreglos subieron de 2,6 a 3,6. Es un indicio y no una prueba: también cambiaron el trabajo y los modelos.

## v3.1: un revisor que no se salta nada

**Problema.** Tres pull requests encadenados pasaron con el mismo tipo de fallo.
**Cambio.** El revisor busca el mismo fallo en el código de alrededor, revisa lo que está apagado como si estuviera encendido y sigue cada fallo hasta lo que ve el usuario.
**Resultado.** No se midió por separado: la v3.2 salió el mismo día.

## v3.2: nada es bueno hasta que se comprueba

**Problema.** Varias piezas decían «todo bien» sin saberlo. De 16 líneas rotas a propósito, las pruebas del propio harness notaron 2.
**Cambio.** Un proveedor tiene que confirmar que terminó, y el harness lo comprueba. Diez áreas de seguridad en cada revisión. Se rompen líneas a propósito para probar las pruebas. La precisión sale solo de lo que juzgas tú.
**Resultado.** Las pruebas del harness notaron 59 de 66 roturas.

## v3.3: para cualquier petición, y para cualquiera

**Problema.** Esperaba un ticket, solo conocía a GPT, estaba en español y guardaba sus datos junto al código.
**Cambio.** Vale cualquier petición, con o sin ticket. Los proveedores se pueden cambiar. El código está en inglés. Tus datos viven fuera del repositorio. Las reglas del repositorio de otra persona se aceptan antes de usarse. `/forge` y `/land` tienen sus propios casos de prueba.
**Resultado.** Los seis casos sacan 1,00 ([tabla](../../evals/README.md), en inglés). Sirven para ver que algo se rompe; no miden mejoras pequeñas.

## v3.4: lo importante lo comprueba un programa

**Problema.** Tres promesas eran solo instrucciones: no cambiar las pruebas para que pasen, no decir «terminado» sin comprobar y no mergear nunca. Una instrucción se puede olvidar en una sesión larga.
**Cambio.** Las pruebas de aceptación se escriben antes del código, tienen que fallar y se bloquean. Un hook no deja terminar a Claude mientras el código actual no haya pasado las comprobaciones. Quien quiera puede hacer además que Claude Code se niegue a mergear, abrir secretos o tirar trabajo. La revisión recibe hechos y no opiniones, limita los comentarios de gusto, separa los fallos que ya estaban y lee el `REVIEW.md` del repositorio desde su rama principal.
**Resultado.** Comprobado con sesiones de verdad y con sus propias pruebas. Aún no se ha medido si reduce los fallos que se escapan.

## v3.5 y v3.6: instalarlo no es un trabajo

**Problema.** Para usarlo había que clonar el repositorio y ejecutar un script que escribía en tu carpeta de Claude Code. Actualizarlo se hacía a mano, y quitarlo también. Y si faltaba algo, como tu nombre en git, te enterabas cuando el trabajo se paraba a medias.
**Cambio.** Es un plugin de Claude Code: un comando lo instala, y otros lo actualizan y lo quitan. `/devline:setup` mira la máquina, dice qué falta y avisa si algo tuyo se llama igual. No cambia nada por su cuenta.
**Resultado.** Comprobado con sesiones de verdad en carpetas de usuario vacías: instalarlo, una primera petición, actualizarlo y desinstalarlo. Aún no lo ha probado nadie que no lo conociera, ni en macOS.

## Qué queda

- Poner fallos a propósito y juzgar hallazgos, para que un revisor pueda salir de N0.
- Probar Gemini y Grok con cuentas reales.
- Casos de prueba para `/polish` y `/calibrate`.
