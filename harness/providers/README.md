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
| `judge` | Con qué nombre se guardan sus votos como juez, si no es el `id`: los de Claude son `judge-opus`. |
| `experimental` | `true` mientras nadie lo haya probado con una cuenta real. |
