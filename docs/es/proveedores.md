# Proveedores

[English](../en/providers.md) · [Volver al README](../../README.es.md)

## Quién hace qué

Claude planifica, decide y habla contigo. Los demás proveedores escriben y revisan si los tienes. Una **familia** son todos los modelos de una empresa: GPT es una, Claude es otra.

| Tienes | Quién escribe | Quién revisa |
|---|---|---|
| Solo Claude | Sonnet | Opus. El veredicto dice que es la misma familia |
| Claude y uno más | El otro, y Sonnet donde hace falta un navegador o servicios | La familia que no escribió |
| Claude y dos más | Lo mismo, en tu orden | Lo mismo. Si hace falta un segundo revisor, sale de la tercera familia |

Los modelos tienden a preferir lo que escribieron ellos ([fuentes](fuentes.md)). Por eso el revisor es de otra familia cuando se puede. Sea cual sea, [esto es lo que recibe](land.md#todos-los-revisores-empiezan-de-cero).

## Añadir GPT

Funciona con Codex y su plugin para Claude Code. Necesitas una cuenta de ChatGPT o una clave de la API de OpenAI. En `claude`, de una en una:

```text
/plugin marketplace add openai/codex-plugin-cc
/plugin install codex@openai-codex
/reload-plugins
/codex:setup
```

La última dice si Codex está instalado y con la sesión iniciada, y cómo arreglarlo. `/devline:setup` solo ve si el plugin está, no si has iniciado sesión.

## Elegir el orden

Crea `~/.local/share/devline-harness/policy.json` solo con lo que cambias:

```json
{ "providers": { "order": ["gpt"], "exclude": ["grok"] } }
```

`order` dice quién va primero. `exclude` dice a quién no usar nunca, aunque esté instalado. Comprueba el resultado:

```text
! devline trust quota
```

## Cuando uno se queda sin cuota

El harness lee el aviso, guarda hasta cuándo y le da el trabajo al siguiente. Quien sigue recibe el encargo original, los archivos que quedaron y lo que falta. Pasada la hora, el proveedor se vuelve a usar. Para probarlo antes: `! devline trust quota --clear gpt`.

## Los experimentales

Gemini y Grok están escritos desde su documentación oficial y probados con programas de mentira, no con una cuenta real. Están apagados hasta que los añades a `order`:

```json
{ "providers": { "order": ["gemini"] } }
```

Google dice que Antigravity CLI sustituyó a Gemini CLI en junio de 2026. Este adaptador es para Gemini CLI; para Antigravity todavía no hay.

Si pruebas uno, cuéntanos cómo fue con la plantilla de issue «Provider report».

## Revisar sin poder escribir

Codex garantiza que solo lee. Para los demás, el harness hace una copia desechable del repositorio, le quita las carpetas de configuración de los agentes que conoce (`.claude`, `.codex`, `.cursor`, `.gemini`, `.grok`, `.agents`, `.mcp.json`) y los `.env` reales, y comprueba después que no cambió nada. Es una comprobación, no una jaula: el programa corre con tus permisos y sigue leyendo el `AGENTS.md`, el `CLAUDE.md` o el `GEMINI.md` del código. No lo uses para revisar código de alguien en quien no confías.

## Añadir el tuyo

Basta con un archivo en `~/.local/share/devline-harness/providers/`. [La guía](../../harness/providers/README.md#adding-another-one) trae un ejemplo para copiar y cada campo (en inglés).
