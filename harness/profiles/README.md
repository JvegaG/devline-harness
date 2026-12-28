# Perfiles por repo (opcionales)

`bin/profile.mjs` detecta solo el stack, las puertas y el tipo de proyecto de cualquier repo. Tus perfiles se guardan en `~/.local/share/devline-harness/profiles/`, fuera de este repo. Un perfil solo hace falta para lo que **no se puede detectar**. Nombre: `<repo-en-GitHub>.json` (o el de la carpeta si no hay remoto). Un `.harness.json` en la raíz del repo hace lo mismo y gana sobre este, con dos límites porque viene con el repo y lo pudo escribir cualquiera: sus órdenes (`inProgressCmd`, `startCmd` y `gates`) no se usan hasta que las ves y las aceptas con `profile.mjs <repo> --trust <huella>`, y no puede quitar un `alwaysHumanRepo` tuyo.

Claves admitidas (todas opcionales; los arrays se suman, los objetos se mezclan):

```json
{
  "alwaysHumanRepo": false,
  "alwaysHuman": ["src/app/router/**"],
  "ticket": { "inProgressCmd": "comando que mueve el ticket N a In Progress (usa {N})", "branchFrom": "main" },
  "acceptance": { "baseUrl": "http://localhost:3000", "startCmd": "pnpm dev", "notes": "qué hay que tener levantado" },
  "docs": { "dir": "docs/", "kb": "mapa de la base de conocimiento: lleva a un módulo con las reglas vigentes" },
  "stacks": []
}
```

Para fijar o corregir puertas de un stack, añade un objeto a `stacks` con el mismo `dir` y las `gates` a sobrescribir. Un perfil que no es JSON válido para el comando, porque ignorarlo quitaría sus reglas sin avisar.
