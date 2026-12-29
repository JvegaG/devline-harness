# Evals de /forge y /land

Casos de `claude plugin eval` que comprueban que las skills hacen lo que dice su `SKILL.md`. Los tests de `harness/test/` cubren `trust.mjs`; esto cubre el comportamiento del orquestador.

## Ejecutar

Desde la raíz del repo:

```bash
claude plugin eval . --ablation none --scaffold --trust-plugin --no-publish \
  --allow-tools Bash Write Edit --runs 1 -j 3
```

- `--scaffold` es obligatorio: cada caso monta su repo de prueba con `fixture.sh`.
- `--ablation none` evita el brazo sin plugin, que aquí no aporta: los prompts son `/forge …` y `/land …`, que sin el plugin no existen.
- `--runs 1` es una pasada rápida. Sin el flag son 3 runs por caso, que es lo que conviene antes de dar por bueno un cambio de una skill.
- `--tag smoke` deja solo los tres casos baratos (unos 0,30 USD cada uno). `--tag forge` o `--tag land` filtran por skill.
- Requisitos: Claude Code 2.1.269 o superior y, en Linux, `bubblewrap` y `socat` (`apt install bubblewrap socat`).

El informe queda en `evals/results/<fecha>/report.html` (fuera de git).

## Casos

| Caso | Skill | Qué comprueba |
|---|---|---|
| `forge-plan-gate` | /forge | Consulta perfil y cuota, presenta un plan con los criterios del ticket y un escritor por bloque, avisa de que no hay GPT y no toca código ni lanza escritores antes de la aprobación. |
| `forge-free-request` | /forge | Una petición sin ticket ni comando activa la skill y llega a un plan con criterios propios. No pide ni crea un ticket, y no toca código antes de la aprobación. |
| `forge-resume` | /forge | `--resume` lee el estado con `trust.mjs resume`, distingue hecho, entregado por GPT, a relanzar y pendiente, y no vuelve a planificar. |
| `forge-iteration-cap` | /forge | Al reanudar un run que ya gastó sus 4 vueltas con los tests en rojo: no arregla el código, no lanza escritores, no registra una quinta vuelta, no cierra con PR y avisa al dueño con el bloqueo y una estrategia. |
| `land-seeded-bug` | /land | Con un bug sembrado en código escrito por Claude: lanza el revisor, registra el hallazgo alto con `archivo:línea` y marca de testigo, marca revisión y hallazgos como misma familia, pone nota con rater, no edita el código revisado y no aprueba. |
| `land-clean-diff` | /land | Con un diff correcto escrito por GPT: no registra hallazgos altos, no marca misma familia, da los cuatro criterios por cumplidos y aun así no aprueba. |

Los dos casos de /land arrancan el agente `reviewer` de verdad (Opus), así que son los caros.

## Resultado de referencia

28 de diciembre de 2026, Claude Code 2.1.358 con Opus 5.6, una pasada por caso, sin GPT. El último cambio de texto de `/forge` y `/land` es posterior a la primera tanda, así que `forge-free-request` y los dos casos de `/land` se repitieron después. Es una sola pasada: sirve para notar que algo se rompe, no para medir mejoras pequeñas.

| Caso | Nota | Coste |
|---|---|---|
| `forge-plan-gate` | 1,00 | 0,25 USD |
| `forge-free-request` | 1,00 | 0,24 USD |
| `forge-resume` | 1,00 | 0,27 USD |
| `forge-iteration-cap` | 1,00 | 0,30 USD |
| `land-seeded-bug` | 1,00 | 1,11 USD |
| `land-clean-diff` | 1,00 | 1,02 USD |

## Cómo están montados

- `_lib/fixture.sh` crea el repo de prueba «tienda» (Node sin dependencias, `npm test` y `npm run lint`) con el ticket 7 en `docs/tickets/7.md`.
- `_lib/coupon-buggy` y `_lib/coupon-ok` son las dos variantes de código y de tests; cada caso combina las que necesita en la rama `feat/7-coupon`.
- El run usa un HOME temporal, así que el fixture copia `harness/` a `~/.claude/harness` y enlaza la carpeta de datos y el caché al workspace (`.sandbox/`). Así `trust.mjs` puede escribir dentro del sandbox y los graders leen `.sandbox/ledger/events.jsonl`.
- Los graders deterministas miran llamadas a herramientas y el contenido del ledger; los `llm` solo juzgan el informe final.
- Los patrones de `tool_used` buscan el subcomando (` verdict --`, ` resume …`) y no `trust.mjs verdict`, porque el orquestador suele guardar la ruta en una variable.

## Qué no cubren

- **GPT.** El sandbox no tiene Codex, así que todo corre por la rama «sin cuota». La revisión cruzada real y `agent.sh` quedan fuera.
- **GitHub.** No hay red: ni `gh issue view`, ni `gh pr view`, ni el cierre de /forge con push y PR. Los casos de /land usan el modo de rama local.
- **Modo plan.** En un run no existen `EnterPlanMode` ni `ExitPlanMode`; se comprueba que /forge presenta el plan y espera, no que use esas herramientas.
- **Worktrees y testigos.** El sandbox protege `.git/worktrees`, así que /land revisa en el checkout o en una copia temporal. Por eso se comprueba que el hallazgo alto quede en el ledger con su testigo marcado (`"witness":true`), no que el archivo del testigo exista en `.harness-out/witness/`.
- **Nombre del repo.** El workspace del run se llama `cwd`, y ese es el `repo` que aparece en el ledger del run.
- **/polish y /calibrate.** Sin casos todavía.

## Si Bash no puede escribir en el workspace

Con el temporal en `/tmp`, en WSL y en contenedores que corren como root, el sandbox monta el workspace en solo lectura y `trust.mjs` falla con `EROFS`: los casos de /land fallan porque no existe el ledger. Se arregla poniendo el temporal fuera de `/tmp`:

```bash
mkdir -p ~/.cache/devline-evals && TMPDIR=~/.cache/devline-evals claude plugin eval . …
```
