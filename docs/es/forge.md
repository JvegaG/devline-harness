# /forge: que funcione

[English](../en/forge.md) · [Volver al README](../../README.es.md)

## Para qué sirve

Convierte una petición en un pull request que cumple los criterios que aprobaste.

```mermaid
stateDiagram-v2
  state "Plan con criterios numerados" as Plan
  state "Pruebas de aceptación" as Tests
  state "Pruebas de aceptación bloqueadas" as Frozen {
    state "Escribir código y pruebas unitarias" as Build
    state "Comprobación final" as Check
    state "Un arreglo concreto" as Fix
    [*] --> Build
    Build --> Check
    Check --> Fix: algo falla
    Fix --> Check: vuelta 2, 3 o 4
  }
  state "Código y comprobación final, sin pruebas bloqueadas" as Manual
  state "Para y te dice por qué" as Stopped
  state "Pull request y /land" as PR
  [*] --> Plan
  Plan --> Plan: pides cambios
  Plan --> Tests: lo apruebas
  Plan --> Manual: lo apruebas, y solo lo puede comprobar una persona
  Tests --> Frozen: al ejecutarlas falla, como debe ser
  Frozen --> Tests: una está mal y dices que sí
  Frozen --> Stopped: 4 vueltas usadas
  Frozen --> PR: todo pasa
  Manual --> PR: todo pasa, y dice qué tienes que comprobar
  Manual --> Stopped: 4 vueltas usadas
  Stopped --> Frozen: decides cómo seguir
  Stopped --> Manual: lo mismo, si no había pruebas bloqueadas
  PR --> [*]
```

## Cuándo usarla y cuándo no

Úsala para una función nueva, un arreglo o un refactor que querrías revisar. Un cambio de una o dos líneas que compruebas de un vistazo va más rápido pidiéndoselo a Claude directamente: aquí el plan y la revisión costarían más que el cambio.

## Ejemplo

```text
/forge Necesito que el carrito acepte cupones de descuento en porcentaje
/forge #212
/forge https://github.com/ana/shop/issues/212 ~/code/shop
```

Este es un plan real, resumido y traducido, para el primero:

```text
Qué existe ya
- src/cart.js:1 tiene roundMoney y src/cart.js:5 tiene subtotal(items).
- AGENTS.md pide funciones puras y sin dependencias. Una entrada no válida lanza RangeError.

Criterios de aceptación
1. applyCoupon(100, 15) devuelve 85.
2. Un percent menor que 0, mayor que 100, NaN, infinito o que no sea un número lanza RangeError.
3. Los límites son válidos: 0 % deja el total igual y 100 % devuelve 0.
4. Un total negativo, no finito o que no sea un número lanza RangeError.
5. El resultado se redondea a 2 decimales: applyCoupon(19.99, 10) devuelve 17.99.

Trabajo
| Bloque  | Archivos          | Quién escribe             |
| Función | src/cart.js       | implementer de Sonnet     |
| Pruebas | test/cart.test.js | otro implementer de Sonnet|

¿Apruebas este plan o cambiarías algo?
```

## Qué comprueba un programa, para que nadie tenga que acordarse

Una instrucción se puede olvidar en una sesión larga. Estas tres cosas no dependen de que Claude se acuerde:

| Qué | Cómo | Qué no cubre |
|---|---|---|
| Las pruebas de aceptación no cambian para que el código pase | Un hook impide editarlas. Además, `devline trust checks` las compara con el commit que ves en la rama, porque un comando de terminal no pasa por el hook | Una prueba mal escrita desde el principio: léelas, son cortas. Y lo que decide cómo se ejecutan, como el script de `package.json` o la configuración de la herramienta de pruebas: solo se bloquean los archivos nombrados, y lo demás se ve en la revisión |
| «Terminado» quiere decir comprobado | Cuando Claude va a parar, otro hook mira si el código actual pasó las comprobaciones. Si no, vuelve al trabajo | Tras 3 veces seguidas lo deja parar y te avisa, para que no dé vueltas sin fin |
| Una prueba que no comprueba nada | Las pruebas de aceptación tienen que fallar antes de que exista el código; si no, no se aceptan | Una prueba que falla por otro motivo. La comprobación final rompe líneas a propósito para encontrarlas |

Si una prueba bloqueada está mal, Claude te explica por qué y espera tu sí. El motivo queda escrito en el pull request.

El segundo hook solo actúa en la sesión que lleva ese `/forge`. También deja parar a Claude mientras hay agentes trabajando o mientras espera una decisión tuya. Si lo único que sigue en marcha es un comando, como un servidor de desarrollo, también lo deja parar, pero te avisa de que el trabajo aún no está comprobado.

[Qué puede impedir un programa](limites.md) tiene la lista completa, con lo que se escapa.

## Qué te pedirá

- Aprobar el plan. Antes no se escribe código, y solo ejecuta comandos para mirar tu repositorio. Con un ticket, su tarjeta puede pasar antes a «In progress».
- Aceptar las reglas que traiga el repositorio, si las hay.
- Permiso para instalar dependencias o levantar servicios.
- Una decisión, si se acaban las 4 vueltas o dos reglas se contradicen.
- Tu sí para cambiar una prueba de aceptación que resultó estar mal.

No pide un ticket. Si tu repositorio lo exige, el plan lo dice y se ofrece a crearlo.

## Qué puede salir mal

| Qué ves | Qué significa | Qué hacer |
|---|---|---|
| Dice que ha usado sus 4 vueltas de 4 | Está atascado. Dice qué criterio falla, por qué y qué propone | Aprobar la propuesta o cambiar el criterio |
| «OUT OF QUOTA» | Un proveedor se quedó sin cuota | Nada: sigue otro |
| «Over the ceiling (800/30)» | Más de 800 líneas reales o 30 archivos | Aceptar que se divida en varios pull requests |
| «Work is NOT checked» | Claude intentó terminar 3 veces sin pasar las comprobaciones | Pregúntale qué falla o dile que abandone el trabajo |
| Una rotura que nadie nota | Las pruebas no comprueban esa línea | Añade una prueba o explica por qué no importa |

Esta es una parada real al llegar al tope, traducida:

```text
Qué bloquea
- Criterio 2: src/cart.js:10 usa percent < 0 && percent > 100, que nunca puede
  cumplirse. Debería ser ||.
- Criterio 3: total no se valida nunca.

Por qué se atascó: las cuatro vueltas mandaron el mismo encargo al mismo agente.
```

## Cómo retomarla

Si se acaba la cuota de Claude o cierras la sesión, el estado queda guardado en el repositorio, en `.harness-out/`:

```text
/forge --resume forge-shop-212
```

`forge-shop-212` es el nombre de ese trabajo, el *run*. `/forge` lo elige con el repositorio y el ticket o la petición. Para encontrarlo, mira el archivo en `.harness-out/` y quítale el primer `forge-` y el `.json`: `forge-forge-shop-212.json` es el run `forge-shop-212`.

Dice qué está hecho, qué confirmó su autor mientras tanto y qué falta. No vuelve a planificar.
