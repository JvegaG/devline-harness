[English](README.md)

# devline-harness

Una software factory ligera para [Claude Code](https://code.claude.com/docs). Pides un cambio con tus palabras. Claude lo planifica, reparte el trabajo entre los agentes de código que ya tienes, comprueba el resultado y te trae un pull request revisado. **Tú apruebas el plan y tú decides el merge.**

## Qué problema resuelve

Un agente de código trabaja rápido, pero también dice «terminado» cuando no lo está, se pone buena nota a sí mismo y gasta tokens revisando cada paso. Este harness le pone cuatro límites:

- **No se escribe código antes de que apruebes el plan.** El plan trae criterios de aceptación numerados, y son el contrato hasta el final.
- **«Terminado» hay que demostrarlo.** Las comprobaciones pasan, cada criterio tiene su evidencia y se rompen líneas a propósito para ver si las pruebas lo notan.
- **Quien escribe no revisa.** El revisor es de otra familia de modelos si la tienes, y un Claude con el contexto limpio si no.
- **Nunca aprueba ni mergea.** Te da hallazgos con evidencia y un veredicto. También mide cuántas veces acierta cada revisor.

Es una factory *ligera*: atiende una petición cada vez, sin cola, y una persona decide qué entra.

## Cómo funciona

```mermaid
flowchart TD
  A["Tu petición<br/>o un ticket"] --> B["/forge<br/>plan con criterios"]
  B --> C{"Apruebas<br/>el plan"}
  C --> D["Los agentes escriben<br/>por bloques"]
  D --> E["Una comprobación final"]
  E -- "falla, hasta 4 vueltas" --> D
  E --> F["Pull request"]
  F --> G["/land<br/>revisión y veredicto"]
  G --> H{"Tú decides<br/>el merge"}
```

## Instalación

Necesitas [Claude Code](https://code.claude.com/docs), Node 22.13 o posterior y git. Para trabajar con pull requests, también [`gh`](https://cli.github.com) con la sesión iniciada.

```bash
git clone https://github.com/JvegaG/devline-harness ~/devline-harness
bash ~/devline-harness/install.sh
```

El instalador enlaza las skills y los agentes en `~/.claude`, añade dos hooks (uno protege las pruebas y el otro no deja a Claude terminar sin comprobar) y te dice qué falta. Si ya había algo con el mismo nombre, guarda una copia.

## Tu primera petición

Abre `claude` en tu repositorio y pide lo que necesitas. No hace falta un ticket:

```text
Necesito que el carrito acepte cupones de descuento en porcentaje, y que no se
pueda poner un porcentaje imposible. Hazlo con el harness.
```

Recibes un plan y nada más hasta que respondas. Esto es parte de uno real, traducido:

```text
Criterios de aceptación
1. applyCoupon(100, 15) devuelve 85.
2. Un percent menor que 0, mayor que 100, NaN, infinito o que no sea un número lanza RangeError.
3. Los límites son válidos: 0 % deja el total igual y 100 % devuelve 0.
…
¿Apruebas este plan o cambiarías algo?
```

Con un ticket funciona igual: `/forge #212`.

## Las cuatro skills

| Skill | Qué hace | Cuándo |
|---|---|---|
| [`/forge`](docs/es/forge.md) | Convierte una petición en un pull request comprobado | En cada trabajo |
| [`/land`](docs/es/land.md) | Revisa un pull request y da un veredicto | La lanza `/forge`; también sirve para cualquier PR |
| [`/polish`](docs/es/polish.md) | Mejora código que funciona pero está mal escrito | Tras el merge, si `/land` le puso menos de 7 |
| [`/calibrate`](docs/es/calibrate.md) | Mide cuánto fiarse de cada revisor | Una vez por semana |

## Proveedores

Claude es obligatorio y siempre orquesta. Los demás son opcionales: el harness detecta lo que tienes instalado.

| Proveedor | Estado |
|---|---|
| Claude (Claude Code) | Obligatorio |
| GPT (Codex, con su plugin de Claude Code) | En uso |
| Gemini (Gemini CLI) | Experimental y apagado: sin probar con una cuenta real |
| Grok (Grok Build) | Experimental y apagado: sin probar con una cuenta real |

```mermaid
flowchart TD
  A{"¿Hay otro proveedor<br/>disponible?"}
  A -- Sí --> B["Escribe la mayoría<br/>de los bloques"]
  B --> C["Revisa Claude"]
  A -- "Sí, pero escribió Claude" --> D["Revisa el otro proveedor"]
  A -- No --> E["Escribe Claude Sonnet"]
  E --> F["Revisa Claude Opus<br/>con el contexto limpio"]
  F --> G["El veredicto dice que<br/>son de la misma familia"]
```

Quedarse sin cuota no para el trabajo:

```mermaid
flowchart TD
  A["Un proveedor se queda sin cuota"] --> B["Se anota lo que dejó:<br/>archivos, motivo, hora"]
  B --> C{"¿Hay otro proveedor<br/>disponible?"}
  C -- Sí --> D["Sigue desde ahí"]
  C -- No --> E["Claude sigue desde ahí"]
  D --> F["La misma comprobación final"]
  E --> F
```

[Orden, exclusiones y cómo añadir el tuyo](docs/es/proveedores.md).

## Qué puede hacer en tu máquina

- Ejecuta Claude Code y los demás programas con **tus** cuentas y permisos, y ejecuta las pruebas del repositorio que le indiques. Úsalo en repositorios de confianza o dentro de un sandbox.
- Crea ramas, commits y pull requests con tu sesión de git. Nunca aprueba ni mergea.
- Si un repositorio trae sus propias reglas en `.harness.json`, no se usan hasta que las veas y las aceptes.
- Tus mediciones y ajustes se quedan en `~/.local/share/devline-harness/`. No hay telemetría. Los agentes sí envían código a sus proveedores.

Más en [SECURITY.md](SECURITY.md) (en inglés).

## Límites conocidos

- Ningún revisor ha alcanzado todavía un nivel de confianza, así que todo necesita tu revisión. [Por qué](docs/es/medir-la-confianza.md).
- Se usa a diario en Linux y WSL. En macOS solo se ejecutan las pruebas automáticas. Windows sin WSL no está soportado.
- `/polish` y `/calibrate` no tienen pruebas de principio a fin; `/forge` y `/land` sí ([evals](docs/es/evals.md)).
- Varios agentes a la vez necesitan memoria: el límite que usa son 3 o 4 tareas pesadas.

## Documentación

| Empezar | Usar | Entender |
|---|---|---|
| [Primeros pasos](docs/es/primeros-pasos.md) | [Configuración](docs/es/configuracion.md) | [Medir la confianza](docs/es/medir-la-confianza.md) |
| [Problemas](docs/es/problemas.md) | [Proveedores](docs/es/proveedores.md) | [Evolución](docs/es/evolucion.md) |
| | | [Evals](docs/es/evals.md) |
| | | [Fuentes](docs/es/fuentes.md) |

Las ideas y los fallos son bienvenidos en [issues](https://github.com/JvegaG/devline-harness/issues). Para cambiar el código, lee [CONTRIBUTING.md](CONTRIBUTING.md) (en inglés). Licencia: [MIT](LICENSE).
