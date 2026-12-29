# Harness de agentes — piezas compartidas (agnóstico del proyecto)

Sirve igual para cualquier repo: web, API, móvil, escritorio, CLI, librería, infra, monorepo, en TS/JS, Rust, Python, Go… y para proyectos nuevos sin tests.

- `bin/profile.mjs [dir]` — primer paso de /forge, /polish, /land y /calibrate. Detecta stacks, gestor de paquetes, puertas (typecheck, lint, test, e2e, format, mutación), tipo de proyecto y archivos de instrucciones; mezcla tu perfil del repo y `<repo>/.harness.json` si existen. Un `.harness.json` no se usa hasta que lo aceptas.
- `policy.json` — umbrales de confianza, rutas sensibles, topes de vueltas (`forge`) y de push (`push`), áreas de seguridad obligatorias (`land`), disparadores de /polish (`polish`), mínimo juzgado para dar una precisión (`precision`). Todo global; lo de cada repo va en su perfil.
- `principles.md` — bases de diseño: reutilizar antes de crear, SOLID, que aguante crecer. `security.md` — las diez áreas que /land recorre siempre. `rubric.md` — cómo se puntúa. `contracts/` — cómo entrega un proveedor externo. `agent.sh` los añade a cada encargo, así que no hay que pegarlos.
- `providers/` — un archivo por proveedor: cómo se detecta, qué modelo usa, cómo se lanza y cómo avisa de que no tiene cuota. Añadir uno es añadir un archivo (`providers/README.md`).
- `bin/agent.sh <proveedor>` — le encarga escribir (`write`), revisar un PR (`review`) o solo leer (`read`). Sale con 0 únicamente si confirmó que terminó; si no, dice por qué, qué archivos dejó, qué falta y quién puede seguir. El estado queda en `.harness-out/<etiqueta>.delivery.json` y la falta de cuota en `~/.cache/devline-harness/quota-<proveedor>.json`.
- `bin/trust.mjs` — todos los comandos (sin argumentos los lista). La lógica está en `bin/lib/` y los comandos en `bin/commands/`:
  - `forge.mjs`: `preflight` (tamaño, secretos y duplicados antes de publicar), `iter` (vuelta N de M), `delivery` y `resume` (qué se terminó de verdad), `quota` (a quién se le puede encargar trabajo).
  - `review.mjs`: `reviewers`, `authors`, `verdict` (qué queda abierto, quién revisó a quién, seguridad, tamaño y nivel), `pushes`.
  - `findings.mjs`: `record` (el informe entero del revisor, o nada si está incompleto), `defer`/`resolve` (se arregla en otro PR), `label`, `dismiss`, `pending`, `show`, `escape`.
  - `measure.mjs`: `sweep` (cierre tras el merge) y `report` (cuánto fiarse de cada modelo).
- `bin/bite.mjs` — ¿las pruebas notan que el código se rompe? Rompe líneas nuevas de una en una y las ejecuta. Lee TS, JS, Python, Rust, Go, Java, Kotlin, C#, Ruby y PHP (no shell ni SQL), y no instala nada. Si se corta a medias, la siguiente ejecución restaura el archivo.
- `bin/protect-tests.sh` — hook que congela tests de cualquier lenguaje mientras exista `harness-polish.lock`.

Reglas que vienen del entorno del dueño y no del harness (aplícalas solo si el repo o su AGENTS.md las piden): mover el ticket a In Progress, dónde se documenta, convención de ramas y commits, pnpm, puertos.

Pruebas del propio harness: `cd harness && node --test test/*.test.mjs`. Después de cada merge: `trust.mjs sweep --dir <repo>`.

Tus datos no están en este repo: mediciones (`ledger/`), lecciones (`lessons/<servidor>/<dueño>/<repo>.md`), perfiles (`profiles/<servidor>/<dueño>/<repo>.json`), cambios a la política (`policy.json`, solo con lo que cambies; las listas se suman a las del harness) y archivos aceptados (`trusted/`) viven en `~/.local/share/devline-harness/`. `HARNESS_DATA_DIR` cambia esa carpeta. Lo que se puede borrar (logs, encargos, worktrees) está en `~/.cache/devline-harness/`.
