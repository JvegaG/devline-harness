# Problemas

[English](../en/troubleshooting.md) · [Volver al README](../../README.es.md)

Empieza por `/devline:setup`: dice qué falta en tu máquina y cómo arreglarlo.

## Al instalar

| Qué ves | Qué hacer |
|---|---|
| No conoce `--marketplace`, o no encuentra el plugin | Actualiza Claude Code con `claude update`: hace falta la 2.1.275 o posterior |
| «Node 22.13 or later is needed» | Instala o actualiza Node, y abre una sesión nueva de `claude` |
| «each one runs twice» | Usabas el harness antes de que fuera un plugin, y esos hooks siguen puestos. [Cómo quitarlos](migrar.md) |
| `devline: command not found` | Estás en tu propia terminal. Escríbelo dentro de `claude`, con `!` delante: `! devline setup` |
| «git has no name and email for you» | Escribe los dos comandos `git config` que enseña, con tus datos. Sin ellos git se niega a hacer commits |
| Los bloqueos siguen puestos después de desinstalar el plugin | Instálalo otra vez y escribe `! devline setup --remove-guards`, o quita esas líneas de `permissions.deny` en `~/.claude/settings.json` |

## Las skills no aparecen

Escribe `/reload-plugins`, o cierra y abre `claude`. Si siguen sin salir, escribe `/plugin`, entra en **Installed** y comprueba que `devline` está y que está encendido.

Si `/forge` ejecuta otra cosa, tienes una skill o un comando tuyo con ese nombre, en `~/.claude` o en la carpeta `.claude` del repositorio, y el tuyo va primero. `/devline:setup` dice qué archivo es. El nombre completo ejecuta siempre la del plugin: `/devline:forge`. Con las otras tres pasa igual.

## No se usa un proveedor

```text
! devline trust quota
```

| Dice | Por qué |
|---|---|
| «is not installed on this machine» | El programa no está en el `PATH`. En GPT, falta el plugin de Codex para Claude Code, aunque `codex` funcione: en `claude`, ejecuta `/plugin marketplace add openai/codex-plugin-cc` y después `/plugin install codex@openai-codex` |
| «out of quota until …» | Se volverá a usar a esa hora. `devline trust quota --clear` para probar ya |
| «experimental, off» | Añádelo a `providers.order` |
| No aparece | Está en `providers.exclude` |

## El trabajo se para

| Qué ves | Qué hacer |
|---|---|
| Se cortó o lo cerraste | `/forge --resume <run>`. El run está en el nombre del archivo `.harness-out/forge-<run>.json` |
| Usó sus 4 vueltas | Lee qué lo bloquea. Muchas veces hay un criterio mal escrito |
| «the tests already fail … without breaking anything» | Las pruebas no estaban en verde o tardan más que el límite. Usa un comando más rápido |

## La máquina se queda sin memoria

Cada agente y cada tanda de pruebas ocupa memoria. Pide menos cosas a la vez, y no lances dos `/forge` en la misma máquina si tiene poca.

## El ledger está roto

«line N of the ledger is broken» significa que esa línea se cortó. Haz una copia de `~/.local/share/devline-harness/ledger/events.jsonl` y quita solo esa línea.

## Nada de esto ayuda

Abre un [issue](https://github.com/JvegaG/devline-harness/issues) con el comando, el mensaje y tu sistema. Antes quita claves, rutas y nombres de repositorios privados. Si es un fallo de seguridad, [avisa en privado](../../SECURITY.md).
