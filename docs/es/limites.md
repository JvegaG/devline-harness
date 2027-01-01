# Qué puede impedir y qué no

[English](../en/limits.md) · [Volver al README](../../README.es.md)

## Tres clases de regla

| Clase | Cuánto aguanta | Ejemplo |
|---|---|---|
| **Instrucción** | Claude la lee y casi siempre la cumple, pero puede olvidarla en una sesión larga | «No mergees» |
| **Programa** | No depende de la memoria de nadie. Comprueba y responde sí o no | «Las pruebas son las mismas que aprobaste» |
| **Barrera** | Aguanta incluso contra alguien que lo intente, hasta donde la hayas configurado | Una revisión obligatoria en GitHub, o una máquina sin tus credenciales |

El harness está hecho de las dos primeras. **No es una barrera**: te protege de errores y atajos, no de un programa que quiera hacer daño. Las barreras están fuera, y [aquí se explica cómo ponerlas](limites.md#si-necesitas-una-barrera-de-verdad).

## Qué hace cada pieza

| Pieza | Cuándo actúa | Qué impide | Qué se escapa |
|---|---|---|---|
| Hook sobre las pruebas | Cuando Claude o uno de sus agentes edita un archivo | Cambiar una prueba de aceptación bloqueada. Durante `/polish`, también cualquier archivo con nombre habitual de prueba, como `cart.test.js` o `tests/cart.py` | Un cambio hecho con un comando de terminal o por otro proveedor. Durante `/polish`, una prueba con un nombre poco habitual |
| `devline trust checks`, `close` y `preflight` | Al comprobar, cerrar y publicar el trabajo | Seguir con una prueba de aceptación bloqueada que ha cambiado, la cambiara quien la cambiara y como fuera, porque la comparan con el commit | La configuración que decide cómo se ejecutan las pruebas, que la mira la revisión. Y las pruebas de `/polish`: ahí las compara Claude y descarta la versión que tocó una |
| Hook al terminar | Cuando Claude va a parar | Decir «terminado» con código que no ha pasado las comprobaciones | La cuarta vez seguida: deja parar a Claude y te avisa |
| `devline trust preflight` | Antes de publicar | Nada por sí mismo: avisa de secretos, tamaño y código repetido, y Claude tiene que actuar | Un secreto con una forma que no conoce: no hay aviso. Tampoco busca dentro de los archivos binarios, pero te dice cuáles son |
| `devline trust record` | Cuando llega una revisión | Un informe sin las diez áreas de seguridad, con demasiados comentarios de gusto o que llame antigua a una línea de este pull request | Un fallo que el revisor no vio |
| Bloqueos opcionales | Cuando Claude Code va a ejecutar un comando o abrir un archivo, en todas las sesiones | Lo que hayas elegido: mergear con `gh`, abrir los archivos `.env` habituales (`.env`, `.env.local`, `.env.production` y alguno más) y las claves de `~/.ssh`, `~/.aws` y `~/.gnupg`, o los comandos habituales que tiran trabajo | Un secreto con cualquier otro nombre, como `config/credentials.json` o `.env.integration`, y un script que haga lo mismo |

## Cómo decide el hook al terminar

```mermaid
flowchart TD
  A["Claude va a parar"] --> B{"¿Hay un /forge abierto<br/>en esta sesión?"}
  B -- No --> Z["Para"]
  B -- Sí --> C{"¿Hay agentes trabajando, te está<br/>esperando o aún no cambió nada?"}
  C -- Sí --> Z
  C -- No --> D{"¿Este código exacto pasó<br/>las comprobaciones?"}
  D -- Sí --> Z
  D -- No --> H{"¿Sigue en marcha un<br/>comando de terminal?"}
  H -- Sí --> I["Para y te avisa:<br/>Work is NOT checked yet"]
  H -- No --> E{"¿Ya se le devolvió<br/>3 veces seguidas?"}
  E -- No --> F["Vuelve al trabajo,<br/>y se le dice qué falta"]
  E -- Sí --> G["Para y te avisa:<br/>Work is NOT checked"]
```

No ejecuta las pruebas: compara el código que tienes ahora con el que las pasó. En un repositorio muy grande quizá notes la espera.

## Qué sigue siendo una instrucción

- No escribir código antes de que apruebes el plan.
- No mergear, si no añades el bloqueo `merge`.
- Preguntarte antes de desbloquear una prueba. El motivo queda guardado y sale al publicar.
- Preguntarte antes de subir cambios por tercera vez. Un programa las cuenta.

## Si un hook falla

No bloquea nada: escribe el error y deja seguir. Una red de seguridad rota no debe dejarte sin trabajar. Para ver cuáles tienes, busca `hooks` en `~/.claude/settings.json`; para quitarlos, sigue [Desinstalar](primeros-pasos.md#desinstalar).

## Si necesitas una barrera de verdad

- **Para que nadie mergee sin una revisión:** en las reglas de `main` en GitHub, exige una aprobación y no permitas excepciones, tampoco a los administradores. Proteger `main` sin eso no pide ninguna revisión.
- **Para código del que no te fías, o para que un comando no pueda tocar el resto de tu máquina:** un contenedor o una máquina virtual sin tus credenciales.

El [sandbox de Claude Code](https://code.claude.com/docs/en/sandboxing) ayuda contra los descuidos. Está apagado hasta que lo enciendes con `/sandbox`; desde entonces, los comandos solo pueden escribir en tu proyecto y en una carpeta temporal. Pero su propia guía dice que no es un límite de seguridad. Claude puede pedir que un comando se ejecute fuera, en algunos modos sin preguntarte, y los comandos todavía pueden leer casi todos tus archivos.
