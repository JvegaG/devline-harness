# Quality rubric (reviewer in /land and judge in /polish)

Score each dimension from 0 to 10. The final score is the average with these weights, rounded to 1 decimal: in /land `record` computes it; in /polish you do.
Cite `file:line` for every deduction. In /polish you do not know which agent wrote each candidate; guessing biases the score.

| Dimension | Weight | 10 means | Typical deductions |
|---|---|---|---|
| Correctness preserved | 3 | Same behaviour; no new logic hidden inside | Changes semantics, drops branches, silences errors |
| Design (SOLID, cohesion, coupling) | 2 | Each unit has one reason to change; a new case is added without rewriting the earlier ones; dependencies point to lower layers; it holds more volume | God classes, branches by type that grow with every case, contracts with methods nobody uses, one query per item, dependencies that cross layers or modules against the repo's architecture |
| Readability | 2 | Names that explain; short functions; one idea per block | Abbreviations, long functions, deep nesting, style that is not idiomatic for the language |
| Duplication (DRY) | 1 | Reuses what the repo already had; each value in a single place; extracted when they share the reason to change | A function, constant or type that already existed; a copy with one detail changed; premature abstraction |
| Repo conventions | 1 | Follows what the repo's instructions say (AGENTS.md, CLAUDE.md, style guides, ADRs) | Breaks a written rule |
| Comments | 0.5 | Only decisions or complex algorithms | Comments that narrate the code |
| Size of the change | 0.5 | Smallest diff for the goal | Massive cosmetic changes without a reason |

In a /land review, use the reviewer's JSON: the scores go in its `quality` field.

When /polish asks you to score a single version, answer with this JSON and nothing else:

```json
{"candidate":"A","scores":{"correctness":9,"design":8,"readability":8,"dry":9,"conventions":10,"comments":10,"size":9},"final":8.8,"deductions":[{"file":"src/x.ts","line":12,"dim":"design","why":"..."}],"verdict":"keep|improve|discard"}
```

How to read the scale (the owner uses the same one when scoring blind for the kappa):
- 0–6 bad · 7–8 acceptable · 9–10 good. Below 7, /land recommends /polish for that module.

Pairwise comparison (/polish): with two versions A and B of the same code, apply the same rubric to both and return `{"winner":"A|B|tie","score":<score of the candidate asked for>,"deductions":[…]}`. `tie` when the weighted difference is < 0.3 or only a matter of taste.
