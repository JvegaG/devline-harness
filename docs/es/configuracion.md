# Configuración

[English](../en/configuration.md) · [Volver al README](../../README.es.md)

## Dónde está cada cosa

| Carpeta | Qué guarda | ¿Se puede borrar? |
|---|---|---|
| `~/.claude/plugins/` | El código. Esta carpeta la gestiona Claude Code | A mano no: [desinstala el plugin](primeros-pasos.md#desinstalar) |
| `~/.local/share/devline-harness/` | Tus mediciones, lecciones, perfiles y ajustes | No: solo están ahí |
| `~/.cache/devline-harness/` | Registros, encargos, carpetas de trabajo | Sí, sin nada en marcha |
| `<repo>/.harness-out/` | Estado e informes de cada trabajo | Cuando el trabajo termine |

`HARNESS_DATA_DIR` cambia la segunda. El harness no tiene telemetría. Pero los agentes sí leen una parte: las lecciones de un repositorio y los encargos llegan al proveedor que hace el trabajo. No escribas secretos en ellos.

## Tus ajustes

`~/.local/share/devline-harness/policy.json` guarda solo lo que cambias. Lo demás sale de [`harness/policy.json`](../../harness/policy.json), que trae notas en inglés en la mayoría de los grupos.

```json
{
  "forge": { "maxIterations": 3 },
  "push": { "maxPerPr": 3 },
  "alwaysHuman": ["src/pricing/**"]
}
```

| Valor | Por defecto | Qué hace |
|---|---|---|
| `forge.maxIterations` | 4 | Vueltas antes de parar |
| `forge.switchStrategyAfter` | 2 | Arreglos seguidos antes de cambiar quién lo hace |
| `push.maxPerPr` | 2 | Subidas con cambios por pull request |
| `land.maxStyleFindings` | 5 | Comentarios de gusto que se aceptan en cada revisión. Solo se puede bajar |
| `polish.triggerBelow` | 7 | Nota por debajo de la cual se recomienda `/polish` |
| `alwaysHuman` | acceso, pagos, migraciones, CI, dependencias… | Rutas que siempre revisa una persona. Las tuyas se suman |

Un nombre mal escrito para el comando en vez de ignorarse.

## Un repositorio

El harness detecta el lenguaje, los comandos y el tipo de proyecto. Para lo que no se puede detectar, crea un perfil en `~/.local/share/devline-harness/profiles/github.com/<owner>/<repo>.json`. Escribe el dueño y el repositorio **en minúsculas**, aunque GitHub muestre mayúsculas; si no, el perfil no se encuentra:

```json
{
  "acceptance": { "startCmd": "npm run dev", "baseUrl": "http://localhost:3000" },
  "stacks": [{ "dir": ".", "gates": { "test": "npm run test:unit" } }]
}
```

[Todas las claves](../../harness/profiles/README.md) (en inglés).

## Reglas que vienen con el repositorio

Un repositorio puede traer un `.harness.json` con las mismas claves. Lo pudo escribir otra persona y puede contener comandos, así que **no se usa nada de él hasta que lo ves entero y lo aceptas**. Si cambia, se te vuelve a preguntar. La única excepción es una regla que pide más revisión humana.

## Las reglas de tu equipo

El harness lee `AGENTS.md` y `CLAUDE.md`, y mandan sobre lo que trae por defecto: nombres de ramas, estilo de los commits, dónde documentar.
