---
name: calibrate
description: Measures how far to trust each agent of the harness. It seeds known bugs in a disposable branch to measure the reviewers' recall, collects pending labels and shows the trust report (precision, recall, agreement of the judges with the owner, escapes and level N0/N1/N2 per agent, repo and language) with the modules that could use /polish. Use it with /calibrate [seed|report|label] [repo], or when the user asks in any language "how much can I trust the reviewer?", "measure the agents", "trust level", "¿cuánto confío en el revisor?", "mide a los agentes", "nivel de confianza".
argument-hint: "seed <repo> [--n 8] | report [repo] | sweep [repo] | label  e.g. /calibrate sweep shop"
---

# /calibrate: measure trust

Goal: that each agent's level comes from data (the owner's labels, seeded bugs, agreement of the judges with them, and escapes), so that whether a PR is eligible does not depend on intuition.

Project-agnostic: `repo` and `lang` come from `node ~/.claude/harness/bin/profile.mjs <repo>`. Everything comes from `~/.local/share/devline-harness/ledger/events.jsonl` (or `$HARNESS_DATA_DIR/ledger/`) through `node ~/.claude/harness/bin/trust.mjs`. Thresholds in `policy.json`. Always write to the user in the language they use.

## Two ideas that are not mixed
- Level of the reviewer (N0/N1/N2, per agent × language and with a minimum per repo): how often it is right. `report` gives it.
- Eligibility of a PR: the level required by the kind of PR (N1: docs, tests, polish, lint, UI with screenshots; N2: feature, fix, refactor), size, sensitive paths, authorship and, in polish, calibrated judges. `trust.mjs verdict` gives it in /land.

Each reviewer is measured separately, so the level comes out the same with one or two reviewers per PR. Findings from same-family reviews (with no other provider available) count for precision, because the owner's label judges whether the problem is real whoever the author is, and `report` says how many there are. Their escapes count the same: that is exactly where author bias is most expected to make it fail. /land records with `trust.mjs record` who ran in each PR: an escape only counts against the reviewers that ran.

## report [repo] (weekly report)
`trust.mjs report [--repo R]` and show the table as it is; the "What is missing" column is already calculated. There is one row per model: "◂" marks the one in use now, and changing models does not erase what was measured for the previous one.
- How to read precision: "Addressed" says in how many findings the code changed where they pointed, not whether they were right, because /land forces the serious ones to be fixed. Precision comes only from what the owner judged, weighting addressed and unaddressed findings by their size. With fewer than `precision.minPerGroup` judgements in either of them, "not measured": it is better than a 100% that means nothing.
- Rows with repo `*` group all the agent's repos in that language; those of each repo also require `minRepoLabeled` labels of their own.
- At the end come the "Modules that could use /polish": rubric score from /land below 7; fixes and style findings are next to it as data. Propose `/polish` to the owner for the first two; do not launch it without their OK.

## sweep [repo]
Closing after each merge: `trust.mjs sweep --dir <repo> [--pr N] [--dry-run]`. A finding whose area (file ±5 lines) changed in a commit after the review counts as addressed, just like one the reviewer confirmed as fixed in the second pass. It also proposes escapes: a fix or revert in the following 7 days that corrects lines written by that PR. They are recorded only if the owner confirms them, and they appear in every sweep until they answer.

## label (the weekly queue, ~5 min)
`trust.mjs pending --limit 10` puts the unaddressed ones first, then the sample (20% of the addressed ones, to measure the inference) and last the PRs without a sweep.
- Evidence: `trust.mjs show <id>` gives the code at the time of the review and the later commits that touched it. Show that, not the current code: an addressed finding no longer exists in `main`.
- Question: "was the reviewer right to point this out, looking at the code as it was when it reviewed?". `valid` = a real problem that deserved a fix; `false` = the reviewer was wrong, or it was intentional and correct; `style` = true but without impact.
- Record only what the owner answers (`trust.mjs label <id> valid|false|style`); if it is ambiguous, ask. Claude does not label for them or in bulk, because their labels are the measure of precision.
- Old findings the owner does not want to judge: `trust.mjs dismiss <id…>` or `dismiss --before <date> --unaddressed`. They leave the queue but still count as findings not judged: clearing the queue does not improve precision. If they were high or medium, the verdict of their PR says so.
- `sweep --rescan` recalculates the automatic labels when the inference rule changes.

## Agreement of the judges
It comes from whatever /polish runs there are: each blind vote by the owner (`pref --rater human`) is paired with the preference of each judge (`judge-opus`, `judge-<provider>`) on the same candidate. It measures how often they agree, with one vote per candidate. /polish runs are not launched only to measure it: with few runs the judges stay at N0, and that only affects the eligibility of `polish-refactor-tests-intact` PRs.

## seed <repo>: measuring recall without knowing the language
1. Disposable worktree from `main`: `~/.cache/devline-harness/wt/<repo>-seed-<run>` on branch `calib/<run>`.
2. If no other provider is available (`trust.mjs quota`), seeding to measure reviewer-claude is postponed, and you say why: seeding with Claude would measure Claude with its own patterns. Measuring a provider that is not available cannot run either. The seeder is from a family other than the reviewer being measured (an external provider seeds to measure reviewer-claude, and the other way round; to measure several, alternate by run), because a model recognises its own patterns more easily. Order: inject N bugs (8 by default, 5 of them of `high` severity, to reach sooner the number of severe ones the Wilson bound needs), realistic and subtle, suited to the language and the kind of project, without touching tests. Universal families: off-by-one, inverted condition, swallowed error, dangerous default value, broken written rule of the repo. By language: TS/JS forgotten `await` or loose comparison; Rust `unwrap` on an error path or a `clone` that changes semantics; Python mutable default or too broad an exception; Go ignored error or goroutine without cancellation; API missing validation or wrong HTTP code; UI state not reset or untranslated text; infra exposed port or volume without persistence. Each bug in its own commit and a manifest `.harness-out/seed-manifest.json` (`[{id, file, line, severity, description}]`).
3. The manifest is not shown to the reviewer. Launch the /land reviewer on the diff with its normal order, but do not run `record`: seeded failures are not findings of a PR and would dirty the ledger.
4. Count the found ones: a finding counts if it points to the same file ±5 lines and the same cause. You propose the matching and show it to the owner in a table.
5. Record per reviewer: `trust.mjs seed --agent <a> --repo <r> --lang <l> --run <run> --model <model> --seeded N --found K --seeded-high H --found-high Kh`.
   - Severe recall is evaluated with the Wilson lower bound and needs at least `minSeededHigh` severe bugs in total (12 at N1): it takes several runs.
   - With the N1 threshold (0.85, z = 1.28) 12/12 passes and 11/12 does not; one miss is tolerated from 21 severe bugs and two from 31. The threshold is not lowered because bugs seeded by an LLM are easier to find than real ones and the measured recall is already optimistic; with 5 severe ones per run, 21 are reached in about 4–5 runs.
   - Graded difficulty: if a reviewer finds everything two runs in a row, the next seeder is asked for subtler bugs (business logic, interaction between two files, failure only with specific data), because a sustained 100% measures the seeding and not the reviewer.
   - Cadence: one run per week and active repo, alternating the family that seeds. It costs tokens; the owner only spends ~3 min confirming the matching.
6. Clean up: `git worktree remove` and delete the branch. `calib/*` branches are not pushed to the remote.

## Reading the numbers
A single run means nothing: look at the trend. An agent goes up a level only when `report` says so; a serious escape lowers it even if everything else goes well.
