# Primeros pasos

[English](../en/getting-started.md) · [Volver al README](../../README.es.md)

Los programas del harness escriben en inglés. Los agentes te responden en tu idioma.

## Antes de instalar

| Necesitas | Para qué |
|---|---|
| Claude Code, con la sesión iniciada | Orquesta. Sin él no funciona nada |
| Node 22.13 o posterior | Los comandos del harness |
| git y Python 3 | Las ramas y el hook que congela las pruebas |
| `gh`, con la sesión iniciada (opcional) | Pull requests y tickets de GitHub |
| `gitleaks` (opcional) | Una segunda búsqueda de secretos antes de publicar |
| Codex y su plugin de Claude Code (opcional) | Para que GPT pueda escribir y revisar |

## Instalar

```bash
git clone https://github.com/JvegaG/devline-harness ~/devline-harness
bash ~/devline-harness/install.sh
```

No lo clones en `~/.claude`: el instalador enlaza desde ahí a tu clon. Para actualizar, haz `git pull` en el clon. Repite el instalador si pide algo nuevo.

## Comprobar que funciona

```bash
node ~/.claude/harness/bin/trust.mjs quota
```

Dice quién puede trabajar. En una máquina solo con Claude:

```text
gpt: Codex is not installed on this machine. To add it: /plugin marketplace add openai/codex-plugin-cc and then /plugin install codex@openai-codex
Only Claude: Claude writes and reviews
```

Ahora mira qué entiende el harness de tu repositorio:

```bash
node ~/.claude/harness/bin/profile.mjs ~/code/shop
```

```text
## . · js · lib · npm
- install: npm ci
- lint: npm run lint
- test: npm run test
```

Esos comandos son las **puertas**: las comprobaciones automáticas que un cambio tiene que pasar. Si alguna está mal, [corrígela en tu perfil](configuracion.md).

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

Borra los enlaces `forge`, `land`, `polish` y `calibrate` de `~/.claude/skills`, los de los agentes en `~/.claude/agents` y `~/.claude/harness`. Quita el hook `protect-tests.sh` de `~/.claude/settings.json`. Tus datos están en `~/.local/share/devline-harness/`: bórralos solo si no quieres tus mediciones.
