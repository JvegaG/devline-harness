# Primeros pasos

[English](../en/getting-started.md) · [Volver al README](../../README.es.md)

Los programas del harness escriben en inglés. Los agentes te responden en tu idioma.

## Antes de instalar

| Necesitas | Para qué |
|---|---|
| Claude Code, con la sesión iniciada | Orquesta. Sin él no funciona nada |
| Node 22.13 o posterior | Los comandos del harness |
| git | Las ramas y saber si el código ha cambiado |
| `gh`, con la sesión iniciada (opcional) | Pull requests y tickets de GitHub |
| `gitleaks` (opcional) | Una segunda búsqueda de secretos antes de publicar |
| Codex y su plugin de Claude Code (opcional) | Para que GPT pueda escribir y revisar. [Cómo añadirlo](proveedores.md#añadir-gpt) |

## Instalar

Abre `claude` en cualquier carpeta y escribe:

```text
/plugin install devline --marketplace JvegaG/devline-harness
```

Si dice «Add marketplace?», pulsa `y`. Si pregunta dónde, elige «Install for you (user scope)». Está listo cuando dice `Installed devline. Plugin is now active`. Necesita Claude Code 2.1.275 o posterior; para actualizarlo, `claude update`.

### Bloqueos opcionales

El harness nunca mergea, pero eso es una instrucción. Si quieres que sea Claude Code quien se niegue, añade uno o varios grupos de reglas:

| Grupo | Qué impide |
|---|---|
| `merge` | Mergear un pull request con `gh` |
| `secrets` | Abrir los archivos `.env` habituales, claves SSH y credenciales de AWS o GPG |
| `discard` | Comandos que tiran trabajo sin guardar, como `git reset --hard` o `git clean` |

Instalar el plugin no las añade: tú eliges. Pídelo con `/devline:setup guards merge,secrets`, o escríbelo tú dentro de `claude`:

```text
! devline setup --guards                 # enseña las reglas, no cambia nada
! devline setup --guards merge,secrets   # añade esos dos grupos
! devline setup --remove-guards          # quita los que añadió
```

Se guardan en `~/.claude/settings.json`, y al lado queda una copia de cómo estaba. Funcionan al momento, también en la sesión que tengas abierta. Valen para todas las sesiones de Claude Code de tu máquina, no solo para el harness; por eso no se añade ninguno si no lo pides. Miran el texto del comando: un script que haga lo mismo se les escapa. [Qué no cubren, y cómo poner una barrera de verdad](limites.md).

## Comprobar que funciona

En una sesión de `claude`, escribe `/devline:setup`. No cambia nada. Te dice si puedes empezar y cómo arreglar lo que falte:

| Qué mira | Si falta |
|---|---|
| Node y git | No puedes empezar: arréglalo antes |
| Si git sabe tu nombre y tu correo | Git se niega a hacer commits. Sale `✗` dentro de un repositorio y `⚠` fuera, porque puedes tenerlo puesto en cada repositorio |
| `gh` y su sesión | Puedes trabajar, pero sin pull requests ni issues de GitHub |
| `gitleaks` | El harness busca secretos por su cuenta, sin la segunda búsqueda |
| Quién puede trabajar además de Claude | Claude escribe y revisa |
| Los bloqueos opcionales | No hay ninguno puesto |
| Comandos o skills tuyos que se llamen igual que los del harness | Solo sale si hay alguno. El tuyo va primero, y el del harness es `/devline:<nombre>` |

El `!` al principio de una línea la ejecuta como un comando, sin Claude: `! devline setup` enseña lo mismo.

Ahora mira qué entiende el harness de tu repositorio:

```text
! devline profile ~/code/shop
```

```text
## . · js · lib · npm
- install: npm ci
- lint: npm run lint
- test: npm run test
```

El comando `devline` solo existe dentro de Claude Code: en tu propia terminal no se encuentra. Los comandos que salen ahí son las **puertas**: las comprobaciones automáticas que un cambio tiene que pasar. Si alguna está mal, [corrígela en tu perfil](configuracion.md).

## Tu primer trabajo

1. Abre `claude` en el repositorio.
2. Pide algo pequeño: «necesito X, hazlo con el harness».
3. Lee el plan. Fíjate sobre todo en los criterios de aceptación, porque el trabajo se mide con ellos. Pide cambios o apruébalo.
4. Espera. Si algo necesita tu decisión, te pregunta.
5. Lee el veredicto de `/land` y decide el merge.

## Qué vas a ver

| Palabra | Qué significa |
|---|---|
| Criterio de aceptación | Algo que se puede observar y que debe cumplirse al final |
| Puerta (*gate*) | Una comprobación automática: tipos, estilo, pruebas |
| Vuelta (*round*) | Una comprobación final y los arreglos que pide. Hay 4 como máximo |
| Testigo (*witness*) | Una prueba que falla por el fallo que señala el revisor |
| Ledger | El archivo donde se guardan los hallazgos y las notas, en tu máquina |
| N0, N1, N2 | Cuánto fiarse de un revisor, según lo medido |

## Desinstalar

Si añadiste bloqueos, quítalos antes, dentro de `claude`: `! devline setup --remove-guards`. Sin el plugin ese comando ya no existe.

Después, en tu terminal, fuera de `claude`:

```bash
claude plugin uninstall devline@devline
claude plugin marketplace remove devline
```

Tus datos están en `~/.local/share/devline-harness/`: bórralos solo si no quieres tus mediciones. Los registros y archivos temporales están en `~/.cache/devline-harness/`, y los puedes borrar.
