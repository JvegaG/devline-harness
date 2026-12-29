# Problemas

[English](../en/troubleshooting.md) · [Volver al README](../../README.es.md)

## Al instalar

| Qué ves | Qué hacer |
|---|---|
| «Claude Code is missing» | Instalarlo y repetir `install.sh` |
| «The clone cannot be ~/.claude» | Clonarlo en otra carpeta |
| «22.13 or later is needed» | Actualizar Node |
| «already existed: saved as …» | Tenías algo con ese nombre. Compara la copia y bórrala si no la necesitas |
| «some tests fail» | `cd ~/devline-harness/harness && node --test test/*.test.mjs` dice cuáles |

## Las skills no aparecen

Cierra y abre `claude`. Si siguen sin salir, mira los enlaces: `ls -l ~/.claude/skills`. Si moviste el clon, repite `install.sh`.

## No se usa un proveedor

```bash
node ~/.claude/harness/bin/trust.mjs quota
```

| Dice | Por qué |
|---|---|
| «is not installed on this machine» | El programa no está en el `PATH`. En GPT, falta el plugin de Codex para Claude Code, aunque `codex` funcione: en `claude`, ejecuta `/plugin marketplace add openai/codex-plugin-cc` y después `/plugin install codex@openai-codex` |
| «out of quota until …» | Se volverá a usar a esa hora. `trust.mjs quota --clear` para probar ya |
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
