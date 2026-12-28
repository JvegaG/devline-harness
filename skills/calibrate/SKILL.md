---
name: calibrate
description: Mide cuánto fiarse de cada agente del harness. Siembra bugs conocidos en una rama desechable para medir el recall de los revisores, recoge etiquetas pendientes y muestra el informe de confianza (precisión, recall, acuerdo de los jueces con el dueño, escapes y nivel N0/N1/N2 por agente, repo y lenguaje) con los módulos candidatos a /polish. Úsala con /calibrate [seed|report|label] [repo], o cuando el usuario pregunte "¿cuánto confío en el revisor?", "mide a los agentes", "nivel de confianza".
argument-hint: "seed <repo> [--n 8] | report [repo] | sweep [repo] | label  ej: /calibrate sweep tienda"
---

# /calibrate — medir la confianza

Objetivo: que el nivel de cada agente salga de datos (etiquetas del dueño, bugs sembrados, acuerdo de los jueces con él y escapes), para que la elegibilidad de un PR no dependa de la intuición.

Agnóstico del proyecto: el `repo` y el `lang` salen de `node ~/.claude/harness/bin/profile.mjs <repo>`. Todo sale de `~/.local/share/devline-harness/ledger/events.jsonl` (o `$HARNESS_DATA_DIR/ledger/`) vía `node ~/.claude/harness/bin/trust.mjs`. Umbrales en `policy.json`.

## Dos conceptos que no se mezclan
- Nivel del revisor (N0/N1/N2, por agente × lenguaje y con un mínimo por repo): cuánto acierta. Lo da `report`.
- Elegibilidad de un PR: el nivel exigido según el tipo de PR (N1: docs, tests, polish, lint, UI con capturas; N2: feature, fix, refactor), tamaño, rutas sensibles, autoría y, en polish, jueces calibrados. Lo da `trust.mjs verdict` en /land.

Cada revisor se mide por separado, así que el nivel sale igual con uno o con dos revisores por PR. Los hallazgos de revisiones de la misma familia (sin otro proveedor disponible) cuentan para la precisión, porque la etiqueta del dueño juzga si el problema es real sea quien sea el autor, y `report` dice cuántos son. Sus escapes cuentan igual: es justo donde más se espera que falle por sesgo de autor. /land registra con `trust.mjs record` quién corrió en cada PR: un escape cuenta solo contra los revisores que corrieron.

## report [repo] (informe semanal)
`trust.mjs report [--repo R]` y muestra la tabla tal cual; la columna «Qué falta» ya está calculada. Hay una fila por modelo: «◂» marca el que se usa ahora, y cambiar de modelo no borra lo medido del anterior.
- Cómo leer la precisión: «Atendidos» dice en cuántos hallazgos cambió el código donde señalaban, no si acertaban, porque /land obliga a corregir los graves. La precisión sale solo de lo que juzgó el dueño, ponderando atendidos y no atendidos por su tamaño. Con menos de `precision.minPerGroup` juicios en alguno de los dos, «sin medir»: es mejor que un 100 % que no significa nada.
- Las filas con repo `*` agrupan todos los repos del agente en ese lenguaje; las de cada repo exigen además `minRepoLabeled` etiquetas propias.
- Al final aparecen los «Módulos candidatos a /polish»: nota de rúbrica de /land por debajo de 7; las correcciones y los hallazgos de estilo van al lado como dato. Propón al dueño `/polish` para los dos primeros; no lo lances sin su OK.

## sweep [repo]
Cierre después de cada merge: `trust.mjs sweep --dir <repo> [--pr N] [--dry-run]`. Un hallazgo cuya zona (archivo ±5 líneas) cambió en un commit posterior a la revisión queda como atendido, igual que el que el revisor confirmó arreglado en la segunda pasada. También propone escapes: un fix o revert de los 7 días siguientes que corrige líneas escritas por ese PR. Se registran solo si el dueño los confirma y salen en cada sweep hasta que responda.

## label (la cola semanal, ~5 min)
`trust.mjs pending --limit 10` ordena primero los no atendidos, después la muestra (20 % de los atendidos, para medir la inferencia) y al final los PRs sin sweep.
- Evidencia: `trust.mjs show <id>` da el código en el momento de la revisión y los commits posteriores que lo tocaron. Enseña eso, no el código actual: un hallazgo atendido ya no existe en `main`.
- Pregunta: «¿el revisor acertó al señalar esto, mirando el código como estaba cuando revisó?». `valid` = problema real que merecía arreglo; `false` = el revisor se equivocó o era intencionado y correcto; `style` = cierto pero sin impacto.
- Registra solo lo que responda el dueño (`trust.mjs label <id> valid|false|style`); si es ambiguo, pregunta. Claude no etiqueta por él ni en bloque, porque sus etiquetas son la medida de precisión.
- Hallazgos viejos que el dueño no quiere juzgar: `trust.mjs dismiss <id…>` o `dismiss --before <fecha> --unaddressed`. Salen de la cola, pero siguen contando como hallazgos sin juzgar: limpiar la cola no mejora la precisión. Si eran graves o medios, el veredicto de su PR lo dice.
- `sweep --rescan` recalcula las autoetiquetas cuando cambia la regla de inferencia.

## Acuerdo de los jueces
Sale de los runs de /polish que haya: cada voto a ciegas del dueño (`pref --rater human`) se empareja con la preferencia de cada juez (`judge-opus`, `judge-<proveedor>`) sobre el mismo candidato. Se mide en qué porcentaje coinciden, con un voto por candidato. No se lanzan runs de /polish solo para medirlo: con pocos runs los jueces se quedan en N0, y eso solo afecta a la elegibilidad de PRs `polish-refactor-tests-intact`.

## seed <repo> — medir recall sin necesitar saber el lenguaje
1. Worktree desechable desde `main`: `~/.cache/devline-harness/wt/<repo>-seed-<run>` en rama `calib/<run>`.
2. Si no hay otro proveedor disponible (`trust.mjs quota`), la siembra para medir a reviewer-claude se aplaza y lo dice con el motivo: sembrar con Claude mediría a Claude con sus propios patrones. La de un proveedor que no está disponible tampoco puede correr. Sembrador de otra familia que el revisor evaluado (para medir a reviewer-claude siembra un proveedor externo, y al revés; para medir varios, alterna por run), porque un modelo reconoce mejor sus propios patrones. Encargo: inyectar N bugs (por defecto 8, 5 de ellos de severidad `high`, para llegar antes a los graves que exige la cota de Wilson) realistas y sutiles, adecuados al lenguaje y al tipo de proyecto, sin tocar tests. Familias universales: off-by-one, condición invertida, error tragado, valor por defecto peligroso, regla escrita del repo rota. Por lenguaje: TS/JS `await` olvidado o comparación laxa; Rust `unwrap` en camino de error o `clone` que cambia semántica; Python mutable por defecto o excepción demasiado amplia; Go error ignorado o goroutine sin cancelación; API validación ausente o código HTTP incorrecto; UI estado no reiniciado o texto sin traducir; infra puerto expuesto o volumen sin persistencia. Cada bug en un commit aparte y un manifiesto `.harness-out/seed-manifest.json` (`[{id, file, line, severity, description}]`).
3. El manifiesto no se enseña al revisor. Lanza el revisor de /land sobre el diff con su encargo normal, pero no ejecutes `record`: los fallos sembrados no son hallazgos de un PR y ensuciarían el ledger.
4. Cuenta encontrados: un hallazgo cuenta si apunta al mismo archivo ±5 líneas y la misma causa. Tú propones el emparejamiento y lo enseñas al dueño en una tabla.
5. Registra por revisor: `trust.mjs seed --agent <a> --repo <r> --lang <l> --run <run> --model <modelo> --seeded N --found K --seeded-high H --found-high Kh`.
   - El recall de graves se evalúa con la cota inferior de Wilson y exige al menos `minSeededHigh` graves acumulados (12 en N1): hacen falta varios runs.
   - Con el umbral N1 (0,85, z = 1,28) 12/12 pasa y 11/12 no; un fallo se tolera desde 21 graves y dos desde 31. El umbral no se baja porque los bugs sembrados por un LLM son más fáciles de encontrar que los reales y el recall medido ya sale optimista; con 5 graves por run se llega a 21 en unos 4–5 runs.
   - Dificultad graduada: si un revisor encuentra todo dos runs seguidos, el siguiente sembrador pide bugs más sutiles (lógica de negocio, interacción entre dos archivos, fallo solo con datos concretos), porque un 100 % sostenido mide la siembra y no al revisor.
   - Cadencia: un run por semana y repo activo, alternando la familia que siembra. Cuesta tokens; al dueño solo ~3 min para confirmar el emparejamiento.
6. Limpia: `git worktree remove` y borra la rama. Las ramas `calib/*` no se suben al remoto.

## Leer los números
Un solo run no significa nada: mira la tendencia. Un agente sube de nivel solo cuando `report` lo dice; un escape grave lo baja aunque el resto vaya bien.
