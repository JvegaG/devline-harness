# Proveedores

Un archivo por proveedor. El harness carga los de esta carpeta y los que el usuario ponga en `~/.local/share/devline-harness/providers/`; un archivo suyo con el mismo `id` no sustituye al de aquí: se rechaza.

| Campo | Qué es |
|---|---|
| `id` | Nombre de la familia, en minúsculas: `gpt`. Da nombre a su revisor (`reviewer-gpt`). |
| `name`, `tool` | Cómo se le llama en los mensajes y qué programa lo ejecuta. |
| `rank` | Orden por defecto: el menor escribe primero. El usuario lo cambia con `providers.order`. |
| `modelPattern` | Expresión que reconoce sus modelos, con la versión. |
| `models` | Modelo para `write`, `review` y `read`. `<ID>_MODEL` lo sobrescribe. |
| `readOnly` | `true` solo si el programa garantiza que al revisar no puede escribir. Con `false`, revisa en una copia desechable y se comprueba que no cambió nada, tampoco en el original (ni en lo ignorado, la configuración o los hooks). Es una comprobación, no una jaula: el programa corre con sus permisos. En un clon parcial (`--filter`), la copia solo ve lo que el original ya descargó. |
| `installed()` | ¿Está el programa en esta máquina? Sin red y sin gastar cuota. |
| `install` | Qué hacer para instalarlo. |
| `command({ mode, model, effort, requestFile, dir })` | `{ cmd, args, stdin?, env? }`. `stdin` es la ruta de un archivo. El encargo va siempre en un archivo, porque uno largo no cabe como argumento. |
| `quotaError` | Expresión que reconoce la línea con la que avisa de que no hay cuota. |
| `repoConfig` | Opcional. Expresión con otras rutas del repo que el programa carga por su cuenta. De la copia en la que revisa ya se quitan las de los agentes conocidos (`.agents`, `.claude`, `.codex`, `.cursor`, `.gemini`, `.grok`, `.mcp.json` y `.env*`), porque las pudo escribir cualquiera. Las instrucciones del repo (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) se quedan: se revisan como el resto del cambio. |
| `quotaExitsWithZero` | `true` si avisa de la falta de cuota y aun así sale con 0. Sin esto, `quotaError` solo se mira cuando el programa falla: un trabajo que sale bien puede hablar de cuotas. |
| `judge` | Con qué nombre se guardan sus votos como juez, si no es el `id`: los de Claude son `judge-opus`. |
| `experimental` | `true` mientras nadie lo haya probado con una cuenta real. No se usa hasta que el usuario lo añade a `providers.order`, y sale marcado cuando revisa. |

## Añadir otro

1. Copia `gemini.mjs` (recibe el encargo por la entrada estándar) o `grok.mjs` (solo admite un argumento) con el `id` nuevo.
2. Rellena los campos con su documentación oficial y deja el enlace en el comentario. Lo que no esté documentado no se supone: `readOnly: false` y `experimental: true`.
3. Añádelo a `providers.order` en tu `policy.json` y comprueba que aparece en `trust.mjs quota`. Después encárgale algo pequeño en un repo de prueba: `agent.sh <id> prueba <carpeta> write low <encargo.md>`. Tiene que salir con 0 y dejar su informe.
4. Repite con `review` y, si puedes, con la cuota agotada: la línea exacta del aviso es lo que más cambia de un programa a otro.
5. Añade su caso en `harness/test/providers.test.mjs` con un programa de mentira, como los de Gemini y Grok.

## Experimentales

Gemini y Grok están escritos desde su documentación y probados con programas de mentira, no con una cuenta real. Están apagados aunque los tengas instalados: se encienden con `"providers": { "order": ["gemini"] }` en `~/.local/share/devline-harness/policy.json`. Gemini no escribe en una carpeta en la que no confíes: ábrelo antes en ella y acéptala. Si los usas, cuenta cómo fue con la plantilla de issue «Provider report».
