# Qué puede impedir y qué no

[English](../en/limits.md) · [Volver al README](../../README.es.md)

## Tres clases de regla

| Clase | Cuánto aguanta | Ejemplo |
|---|---|---|
| **Instrucción** | Claude la lee y casi siempre la cumple, pero puede olvidarla en una sesión larga | «No mergees» |
| **Programa** | No depende de la memoria de nadie. Comprueba y responde sí o no | «Las pruebas son las mismas que aprobaste» |
| **Barrera** | No se puede cruzar ni a propósito | Las reglas de `main` en GitHub, o un sandbox |

El harness está hecho de las dos primeras. **No es una barrera**: te protege de errores y atajos, no de un programa que quiera hacer daño. Las barreras son de GitHub y de Claude Code, y [aquí se explica cómo ponerlas](limites.md#si-necesitas-una-barrera-de-verdad).

## Qué hace cada pieza

| Pieza | Cuándo actúa | Qué impide | Qué se escapa |
|---|---|---|---|
| Hook sobre las pruebas | Cuando Claude o uno de sus agentes edita un archivo | Cambiar una prueba de aceptación bloqueada, o cualquier prueba durante `/polish` | Un cambio hecho con un comando de terminal o por otro proveedor |
| `trust.mjs checks`, `close` y `preflight` | Al comprobar, cerrar y publicar el trabajo | Lo mismo, lo haga quien lo haga y como lo haga, porque comparan con el commit | La configuración que decide cómo se ejecutan las pruebas. La mira la revisión |
| Hook al terminar | Cuando Claude va a parar | Decir «terminado» con código que no ha pasado las comprobaciones | La cuarta vez seguida: deja parar a Claude y te avisa |
| `trust.mjs preflight` | Antes de publicar | Nada por sí mismo: avisa de secretos, tamaño y código repetido, y Claude tiene que actuar | Un secreto con una forma que no conoce, o dentro de un archivo binario: esos solo los nombra |
| `trust.mjs record` | Cuando llega una revisión | Un informe sin las diez áreas de seguridad, con demasiados comentarios de gusto o que llame antigua a una línea de este pull request | Un fallo que el revisor no vio |
| Bloqueos opcionales | En cada comando de cada sesión | Mergear, abrir secretos o descartar trabajo, según lo que elegiste | Un script que haga lo mismo con otro nombre |

## Cómo decide el hook al terminar

```mermaid
flowchart TD
  A["Claude va a parar"] --> B{"¿Hay un /forge abierto<br/>en esta sesión?"}
  B -- No --> Z["Para"]
  B -- Sí --> C{"¿Hay agentes trabajando<br/>o te está esperando?"}
  C -- Sí --> Z
  C -- No --> D{"¿Este código exacto pasó<br/>las comprobaciones?"}
  D -- Sí --> Z
  D -- No --> E{"¿Ya se le devolvió<br/>3 veces seguidas?"}
  E -- No --> F["Vuelve al trabajo,<br/>y se le dice qué falta"]
  E -- Sí --> G["Para y te avisa:<br/>Work is NOT checked"]
```

No ejecuta las pruebas: solo mira lo que quedó guardado, así que no lo notas.

## Qué sigue siendo una instrucción

- No escribir código antes de que apruebes el plan.
- No mergear, si no añades el bloqueo `merge`.
- Preguntarte antes de desbloquear una prueba. El motivo queda guardado y sale al publicar.
- Preguntarte antes de subir cambios por tercera vez. Un programa las cuenta.

## Si un hook falla

No bloquea nada: escribe el error y deja seguir. Una red de seguridad rota no puede dejarte sin trabajar. Para ver cuáles tienes, busca `hooks` en `~/.claude/settings.json`; para quitarlos, sigue [Desinstalar](primeros-pasos.md#desinstalar).

## Si necesitas una barrera de verdad

- **Para que nadie mergee sin revisión:** protege `main` en los ajustes de tu repositorio en GitHub. También sirve contra un agente con tu sesión.
- **Para que un comando no pueda tocar el resto de tu máquina:** el [sandbox de Claude Code](https://code.claude.com/docs/en/sandboxing).
- **Para código del que no te fías:** una máquina virtual o un contenedor sin tus credenciales.
