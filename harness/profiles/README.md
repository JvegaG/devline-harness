# Perfiles por repo (opcionales)

`bin/profile.mjs` detecta solo el stack, las puertas y el tipo de proyecto de cualquier repo. Tus perfiles se guardan en `~/.local/share/devline-harness/profiles/<servidor>/<dueño>/<repo>.json` en minúsculas, como `profiles/github.com/ana/tienda.json`, fuera de este repo. Sin remoto en un servidor van en `profiles/_local/`; la ruta exacta es la de «Lecciones» que muestra `profile.mjs`, con `profiles` y `.json`. Van así para que un repo ajeno que se llame igual no use el tuyo. Un perfil solo hace falta para lo que **no se puede detectar**. Un `.harness.json` en la raíz del repo hace lo mismo y gana sobre este, pero viene con el repo y lo pudo escribir cualquiera: no se usa nada de él hasta que lo ves entero y lo aceptas con `profile.mjs <repo> --trust <huella>`. Solo vale desde el principio lo que añade revisión humana, y nunca puede quitar la que pides tú.

Claves admitidas (todas opcionales; los arrays se suman, los objetos se mezclan). Cualquier otra clave o tipo es un error:

```json
{
  "alwaysHumanRepo": false,
  "alwaysHuman": ["src/app/router/**"],
  "testPatterns": ["(^|/)pruebas/"],
  "ticket": { "inProgressCmd": "comando que mueve el ticket N a In Progress (usa {N})", "branchFrom": "main" },
  "acceptance": { "baseUrl": "http://localhost:3000", "startCmd": "pnpm dev", "notes": "qué hay que tener levantado" },
  "docs": { "dir": "docs/", "kb": "mapa de la base de conocimiento: lleva a un módulo con las reglas vigentes" },
  "stacks": []
}
```

Para fijar o corregir puertas de un stack, añade un objeto a `stacks` con el mismo `dir` y las `gates` a sobrescribir. Un perfil mal escrito para el comando, porque ignorarlo quitaría sus reglas sin avisar.
