[English](README.md)

# devline-harness

Hace que [Claude Code](https://code.claude.com/docs) trabaje con método. Pides un cambio con tus palabras. Claude lo planifica, reparte el trabajo, comprueba el resultado y te trae un pull request revisado. **Tú apruebas el plan y tú decides el merge.**

Con Claude Code solo ya funciona. Si además tienes GPT, reparte el trabajo con él.

## Qué problema resuelve

Un agente de código trabaja rápido, pero también dice «terminado» cuando no lo está, y se pone buena nota a sí mismo. Un *harness* es lo que se le pone alrededor para poder fiarse de su trabajo: reglas, comprobaciones y límites. Este pone cuatro:

- **No se escribe código antes de que apruebes el plan.** El plan trae criterios de aceptación numerados, y son el contrato hasta el final.
- **«Terminado» hay que demostrarlo.** Pasan las pruebas y las demás comprobaciones de tu repositorio, y cada criterio tiene una prueba u otra demostración. Además, el harness rompe a propósito algunas de las líneas nuevas, mira si las pruebas lo notan y las deja como estaban.
- **Quien escribe no revisa.** El revisor no participó en el trabajo, y es de otra familia de modelos si la tienes. [Qué recibe, y qué no resuelve eso](docs/es/land.md#todos-los-revisores-empiezan-de-cero).
- **El harness nunca aprueba ni mergea.** Te da los problemas encontrados, con evidencia, y te dice si ve el cambio listo. También mide cuántas veces acierta cada revisor.

Atiende una petición cada vez, sin cola. También gasta más que pedírselo directamente a Claude, porque planifica, prueba y revisa: para un cambio de dos líneas que compruebas de un vistazo, no compensa.

## Cómo funciona

```mermaid
sequenceDiagram
  actor T as Tú
  participant C as Claude
  participant W as Agentes que escriben
  participant K as Comprobaciones
  participant R as Revisor
  T->>C: Una petición o un ticket
  C->>T: Plan con criterios numerados
  T->>C: Lo apruebas
  opt Si los criterios se pueden probar de forma automática
    C->>W: Una prueba de aceptación por criterio
    Note over W,K: Al ejecutarlas tienen que fallar,<br/>y entonces se bloquean
  end
  C->>W: El código, por bloques de archivos relacionados
  loop Hasta 4 vueltas. Si la última falla, para y te pregunta
    W->>K: Trabajo terminado
    K->>W: Lo que falla, para arreglar solo eso
  end
  C->>C: Crea el pull request
  C->>R: El cambio, los criterios y las reglas de tu repositorio
  R->>C: Hallazgos con evidencia
  C->>C: Arregla los serios, y se revisan otra vez
  C->>T: Veredicto: si está listo y qué queda abierto
  Note over T: Tú decides el merge
```

Las palabras que vas a ver:

| Palabra | Qué significa aquí |
|---|---|
| Skill | Instrucciones que Claude Code carga cuando escribes un comando, como `/forge` |
| Agente | Un Claude, u otro programa como GPT, que hace una parte del trabajo y cuenta el resultado |
| Comprobaciones | Los comandos de tu propio repositorio: tipos, estilo y pruebas. El harness los encuentra |
| Hook | Un programa pequeño que Claude Code ejecuta solo en ciertos momentos. Puede impedir una acción |
| Bloqueada | Esa prueba no cambia sin que se note: un hook impide a Claude editarla, y otra comprobación nota si lo hizo cualquier otro. Para desbloquearla, Claude tiene que preguntarte y escribir por qué. [Qué no cubre eso](docs/es/limites.md) |

## Instalación

### 1. Qué necesitas

| Necesitas | Cómo comprobarlo | Para qué |
|---|---|---|
| [Claude Code](https://code.claude.com/docs) 2.1.275 o posterior, con la sesión iniciada | `claude --version` | Hace el trabajo |
| [Node](https://nodejs.org) 22.13 o posterior | `node -v` | Los programas del harness |
| git | `git --version` | Las ramas y saber qué ha cambiado |
| [`gh`](https://cli.github.com), con la sesión iniciada | `gh auth status` | Solo para los pull requests e issues de GitHub |

Se usa en Linux y en Windows con WSL. En macOS está [menos probado](#límites-conocidos).

### 2. Instala el plugin

El harness es un plugin de Claude Code. Abre `claude` en cualquier carpeta y escribe:

```text
/plugin install devline --marketplace JvegaG/devline-harness
```

Puede preguntarte dos cosas. Si dice «Add marketplace?», pulsa `y`. Si te enseña el plugin y dónde instalarlo, deja «Install for you (user scope)» y pulsa Enter. Al terminar verás `Installed devline. Plugin is now active`.

Esto es lo que tienes ahora:

- **Cuatro comandos** para pedir trabajo: `/forge`, `/land`, `/polish` y `/calibrate`. Y `/devline:setup`, que revisa tu máquina.
- **Dos hooks.** Uno protege las pruebas que aprobaste y el otro no deja a Claude terminar sin comprobar. Solo actúan mientras el harness trabaja.
- **Seis agentes** que los comandos lanzan cuando los necesitan. Tú no los llamas.

Instalarlo no toca tus repositorios ni tus permisos.

### 3. Comprueba que funciona

En esa misma sesión, escribe:

```text
/devline:setup
```

Mira tu máquina sin cambiar nada, y Claude te dice qué falta y cómo arreglarlo. Si prefieres verlo sin Claude, escribe `! devline setup`:

```text
What it needs
  ✓ Node 24.3.0
  ✓ git 2.43.0

Optional
  ✓ gh 2.60.1, logged in
  · gitleaks is not installed. …

Who can work
  gpt: Codex is not installed on this machine. …
  Only Claude: Claude writes and reviews

Optional guards
  · none. To see what they do: devline setup --guards

Ready. In your repository, write: /forge <what you need>
```

`✓` está bien, `✗` hay que arreglarlo antes de empezar, `⚠` conviene mirarlo y `·` es opcional. Solo con Claude ya puedes trabajar.

Si algo falla, mira en [Problemas](docs/es/problemas.md).

## Tu primera petición

Abre `claude` en tu repositorio, pide lo que necesitas y di que lo quieres «con el harness». No hace falta un ticket:

```text
Necesito que el carrito acepte cupones de descuento en porcentaje, y que no se
pueda poner un porcentaje imposible. Hazlo con el harness.
```

Mientras mira tu repositorio, Claude Code puede pedirte permiso para ejecutar comandos como `devline trust` o `git status`. Es normal: con la opción 2 los aceptas una vez y no te vuelve a preguntar.

Después recibes un plan, y no se escribe nada hasta que respondas. Esto es parte de uno real, traducido:

```text
Criterios de aceptación
1. applyCoupon(100, 15) devuelve 85.
2. Un percent menor que 0, mayor que 100, NaN, infinito o que no sea un número lanza RangeError.
3. Los límites son válidos: 0 % deja el total igual y 100 % devuelve 0.
…
¿Apruebas este plan o cambiarías algo?
```

También puedes usar el comando: `/forge Necesito…`, o `/forge #212` para un issue de GitHub.

Esto es lo que pasa después:

1. **Apruebas el plan**, o pides cambios. Fíjate sobre todo en los criterios: el trabajo se mide con ellos.
2. **Claude trabaja solo.** Escribe las pruebas y el código, los comprueba y abre el pull request. Si algo necesita tu decisión, para y te pregunta.
3. **Lees el veredicto**: qué encontró el revisor, qué está arreglado y qué queda abierto.
4. **Decides el merge.** El harness nunca lo hace.

## Los cuatro comandos

| Comando | Qué hace | Cuándo |
|---|---|---|
| [`/forge`](docs/es/forge.md) | Convierte una petición en un pull request comprobado | En cada trabajo |
| [`/land`](docs/es/land.md) | Revisa un pull request y da un veredicto | La lanza `/forge`; también sirve para cualquier PR |
| [`/polish`](docs/es/polish.md) | Mejora código que funciona pero está mal escrito | Tras el merge, si `/land` le puso al código menos de 7 sobre 10 |
| [`/calibrate`](docs/es/calibrate.md) | Mide cuánto fiarse de cada revisor | Una vez por semana |

Cada uno tiene también un nombre completo, como `/devline:forge`, y así es como sale en el menú. Solo te hace falta si ya tienes una skill tuya con el mismo nombre: el corto ejecuta la tuya.

## Proveedores

Claude es obligatorio: planifica y reparte el trabajo. Los demás son opcionales, y el harness detecta lo que tienes instalado. Los experimentales no participan hasta que los enciendes en tus ajustes.

| Proveedor | Estado |
|---|---|
| Claude (Claude Code) | Obligatorio |
| GPT (Codex, con su plugin de Claude Code) | En uso |
| Gemini (Gemini CLI) | Experimental y apagado: sin probar con una cuenta real |
| Grok (Grok Build) | Experimental y apagado: sin probar con una cuenta real |

```mermaid
flowchart TD
  A{"¿Hay otro proveedor<br/>disponible?"}
  A -- Sí --> B{"¿Quién escribió<br/>el código?"}
  B -- "Casi todo, el otro proveedor" --> C["Revisa Claude"]
  B -- "Casi todo, Claude" --> D["Revisa el otro proveedor"]
  B -- "Los dos, o toca<br/>algo delicado" --> G["Dos revisores, y ninguno<br/>ve lo que dice el otro"]
  A -- No --> E["Escribe Claude Sonnet y<br/>revisa Claude Opus"]
  E --> F["El veredicto dice que<br/>son de la misma familia"]
```

Si otro proveedor se queda sin cuota, el trabajo sigue. Si es Claude, se para, porque es quien dirige: lo hecho queda guardado, y sigues después con [`/forge --resume <run>`](docs/es/forge.md#cómo-retomarla).

```mermaid
flowchart TD
  A["GPT u otro proveedor<br/>se queda sin cuota"] --> B["Se anota lo que dejó:<br/>archivos, motivo, hora"]
  B --> C{"¿Hay otro proveedor<br/>disponible?"}
  C -- Sí --> D["Sigue desde ahí"]
  C -- No --> E["Claude sigue desde ahí"]
  D --> F["La misma comprobación final"]
  E --> F
```

[Orden, exclusiones y cómo añadir el tuyo](docs/es/proveedores.md).

## Qué puede hacer en tu máquina

- Ejecuta Claude Code y los demás programas con **tus** cuentas y permisos, y ejecuta las pruebas del repositorio que le indiques. Úsalo en repositorios de confianza o dentro de un contenedor o una máquina virtual.
- Crea ramas, commits y pull requests con tu sesión de git. Nunca aprueba ni mergea. Eso es una instrucción, no un candado: [qué impide de verdad un programa](docs/es/limites.md).
- Un repositorio puede traer sus propias reglas en `.harness.json`, como qué comando ejecuta sus pruebas. No se usan hasta que las veas y las aceptes.
- Tus mediciones y ajustes se quedan en `~/.local/share/devline-harness/`. No hay telemetría. Los agentes sí envían código a sus proveedores.

Más en [SECURITY.md](SECURITY.md) (en inglés).

## Actualizar y desinstalar

En tu terminal, fuera de `claude`:

| Para | Escribe |
|---|---|
| Actualizar | `claude plugin marketplace update devline` y después `claude plugin update devline@devline` |
| Apagarlo un tiempo | `claude plugin disable devline@devline` (y `enable` para encenderlo otra vez) |
| Desinstalar | `claude plugin uninstall devline@devline` y después `claude plugin marketplace remove devline` |

Después abre una sesión nueva de `claude`, o escribe `/reload-plugins` en la que tengas abierta.

Para que se actualice solo, escribe `/plugin` en `claude`, entra en **Marketplaces**, elige `devline` y activa la actualización automática (*auto-update*).

Si añadiste los [bloqueos opcionales](docs/es/primeros-pasos.md#bloqueos-opcionales), quítalos **antes** de desinstalar, con `! devline setup --remove-guards` dentro de `claude`.

Tus mediciones y ajustes no están en el plugin, así que se quedan cuando lo actualizas o lo desinstalas. Para borrarlos también, borra `~/.local/share/devline-harness/`. Los registros y archivos temporales están en `~/.cache/devline-harness/`, y esa carpeta la puedes borrar siempre que no haya nada en marcha.

## Límites conocidos

- El harness mide cuánto fiarse de cada revisor, y ninguno ha pasado todavía el mínimo. Hasta entonces, todo necesita tu revisión. [Por qué](docs/es/medir-la-confianza.md).
- Se usa a diario en Linux y WSL. En macOS solo se han ejecutado las pruebas del propio harness, no trabajo real. Windows sin WSL no está soportado.
- `/forge` y `/land` tienen exámenes que comprueban cómo se comporta Claude con ellas ([evals](docs/es/evals.md)). `/polish` y `/calibrate` todavía no.
- No hemos medido cuánto cuesta un trabajo completo, de la petición al veredicto.
- Varios agentes a la vez necesitan memoria. No lanza más de 3 o 4 tareas pesadas, como una suite de pruebas completa, al mismo tiempo.

## Documentación

| Empezar | Usar | Entender |
|---|---|---|
| [Primeros pasos](docs/es/primeros-pasos.md) | [Configuración](docs/es/configuracion.md) | [Medir la confianza](docs/es/medir-la-confianza.md) |
| [Problemas](docs/es/problemas.md) | [Proveedores](docs/es/proveedores.md) | [Qué puede impedir](docs/es/limites.md) |
| | | [Evolución](docs/es/evolucion.md) |
| | | [Evals](docs/es/evals.md) |
| | | [Fuentes](docs/es/fuentes.md) |

Las ideas y los fallos son bienvenidos en [issues](https://github.com/JvegaG/devline-harness/issues). Qué cambia en cada versión está en el [registro de cambios](CHANGELOG.md), y para cambiar el código, lee [CONTRIBUTING.md](CONTRIBUTING.md) (los dos en inglés). Licencia: [MIT](LICENSE).
