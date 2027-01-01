# Pasar de una instalación anterior al plugin

[English](../en/migrating.md) · [Volver al README](../../README.es.md)

**Si es tu primera instalación, no necesitas esto.** Sigue el [README](../../README.es.md#instalación).

Esto es para quien ya usaba el harness cuando todavía no era un plugin. El antiguo y el nuevo pueden estar en la misma máquina, pero entonces los comandos cortos ejecutan el antiguo y cada hook puede ejecutarse dos veces.

## Cuál tienes

```bash
ls -ld ~/.claude/harness ~/.claude/skills/forge
```

| La línea empieza por | Qué es | Ve a |
|---|---|---|
| `l`, y tiene una flecha `->` | Enlaces que creó `install.sh` | [Enlaces](migrar.md#enlaces-creados-por-installsh) |
| `d` | Carpetas reales | [Carpetas reales](migrar.md#carpetas-reales) |
| «No such file or directory» en las dos | No hay nada que mover | [README](../../README.es.md#instalación) |

## Enlaces creados por install.sh

Desde el clon con el que lo instalaste:

```bash
cd ~/devline-harness
git pull
bash install.sh --uninstall
```

Quita los enlaces y los dos hooks que creó `install.sh`, y guarda una copia de `settings.json`. Tus mediciones, en `~/.local/share/devline-harness/`, no se tocan, y el plugin las usa. Después [instala el plugin](../../README.es.md#2-instala-el-plugin).

Si termina con «NOT finished», encontró algo que no creó él. Te dice qué es y lo deja como estaba. Si es un hook que habías cambiado a mano, quítalo de `~/.claude/settings.json`: ejecuta un archivo que ya no está.

## Carpetas reales

`install.sh --uninstall` no las borra ni las cambia, y tampoco los hooks que se ejecutan desde `~/.claude/harness`: podrían estar en uso, o ser tuyas. Solo te dice cuáles son. Tú decides cuándo quitarlas, a mano:

1. Mira qué hay dentro de cada una, por si cambiaste algo o no es del harness.
2. Muévelas fuera de `~/.claude`, en vez de borrarlas: `harness`, `skills/forge`, `skills/land`, `skills/polish`, `skills/calibrate` y los agentes que venían con él.
3. En `~/.claude/settings.json`, quita los hooks que ejecutan `protect-tests.sh` y `stop-check.sh`. Sin la carpeta `harness` fallarían.
4. [Instala el plugin](../../README.es.md#2-instala-el-plugin) y abre una sesión nueva de `claude`.

Si esas carpetas tenían dentro mediciones o ajustes, el plugin no los lee: usa `~/.local/share/devline-harness/`.

Mientras estén los dos, `/forge` ejecuta la skill de `~/.claude/skills` y `/devline:forge` ejecuta la del plugin. Con `/land`, `/polish` y `/calibrate` pasa igual. `/devline:setup` te dice qué queda, y no borra nada.
