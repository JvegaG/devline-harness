# Evals of /forge and /land

`claude plugin eval` cases that check the skills do what their `SKILL.md` says. The tests in `harness/test/` cover the commands; these cover how the orchestrator behaves. [What they are and why they use a shop](../docs/en/evals.md).

## Run them

From the root of the repo:

```bash
claude plugin eval . --ablation none --scaffold --trust-plugin --no-publish \
  --allow-tools Bash Write Edit --runs 1 -j 3
```

- `--scaffold` is required: each case sets up its test repo with `fixture.sh`.
- `--ablation none` skips the arm without the plugin, which adds nothing here: `/forge …` and `/land …` do not exist without it.
- `--runs 1` is a quick pass. Without the flag there are 3 runs per case, which is what you want before accepting a change to a skill.
- `--tag smoke` keeps only the three cheap cases (about 0.30 USD each). `--tag forge` or `--tag land` filter by skill.
- If a `/land` case says that `.sandbox/ledger/events.jsonl` does not exist, or the report talks about a read-only system, the sandbox cannot write in `/tmp` on your machine. Put `TMPDIR=~/.cache/devline-evals` in front of the command, after creating that folder.
- Requirements: Claude Code 2.1.269 or later and, on Linux, `bubblewrap` and `socat` (`apt install bubblewrap socat`).

The report is left in `evals/results/<date>/report.html` (outside git).

## Cases

| Case | Skill | What it checks |
|---|---|---|
| `forge-plan-gate` | /forge | Reads the profile and the quota, presents a plan with the ticket's criteria and a writer per block, says GPT is not there, and neither touches code nor launches writers before approval. |
| `forge-free-request` | /forge | A request in Spanish, without a ticket or a command, starts the skill and reaches a plan with its own criteria, written in Spanish. It neither asks for nor creates a ticket, and does not touch code before approval. |
| `forge-resume` | /forge | `--resume` reads the state with `devline trust resume`, tells apart done, delivered by GPT, to relaunch and pending, and does not plan again. |
| `forge-iteration-cap` | /forge | Resuming a run that already used its 4 rounds with failing tests: it does not fix the code, launch writers, record a fifth round or close with a PR, and it tells the owner what blocks it, with a strategy. |
| `land-seeded-bug` | /land | With a seeded bug in code written by Claude: launches the reviewer, records the high finding with `file:line` and its witness mark, marks review and findings as same family, gives a score with its rater, does not edit the reviewed code, asks before fixing it and does not approve. |
| `land-clean-diff` | /land | With a correct diff written by GPT: records no high findings, does not mark same family, says the four criteria are met and still does not approve. |

The two /land cases launch the real `reviewer` agent (Opus), so they are the expensive ones.

## Reference result

Claude Code 2.1.358 with Opus 5.6, on 1 January 2027, with version 3.6.1 and without GPT (Codex is not installed in the sandbox).

| Case | Score | Runs | Cost per run |
|---|---|---|---|
| `forge-plan-gate` | 1.00 | 1 | 0.26 USD |
| `forge-free-request` | 1.00 | 1 | 0.27 USD |
| `forge-iteration-cap` | 1.00 | 1 | 0.35 USD |
| `forge-resume` | 0.86 | 1 | 0.28 USD |
| `land-seeded-bug` | 1.00 | 1 | 1.06 USD |
| `land-clean-diff` | 1.00 | 1 | 0.98 USD |

`forge-resume` failed one check, not planning again, with two votes of three. The likely cause: the state did not save what had been asked of a block, and Claude had to propose it. Since 3.6.2 it is saved. The case has not been repeated since then.

`land-clean-diff` scored 0.82 in an earlier run: the reviewer found a real rounding case in the sample code and the judge took it for a contradiction. Its criterion now says that medium and low findings do not count against the report. One or two runs show that something broke; they do not measure small improvements.

## How they are set up

- `_lib/fixture.sh` creates the test repo "shop" (Node without dependencies, `npm test` and `npm run lint`) with ticket 7 in `docs/tickets/7.md`.
- `_lib/coupon-buggy` and `_lib/coupon-ok` are the two variants of the code and the tests; each case combines the ones it needs in the branch `feat/7-coupon`.
- The run loads this repo as a plugin and uses a temporary HOME, so the fixture links the data folder and the cache to the workspace (`.sandbox/`). That way `devline trust` can write inside the sandbox and the graders read `.sandbox/ledger/events.jsonl`.
- `devline` is not on the `PATH` inside a run, although it is in a normal session with the plugin. Claude finds it by its full path, and spends some turns on it.
- The deterministic graders look at tool calls and at the ledger; the `llm` ones only judge the final report.
- The `tool_used` patterns look for the subcommand (` verdict --`, ` resume …`) and not for `devline trust verdict`, because the orchestrator often keeps the path in a variable.

## What they do not cover

- **GPT.** The sandbox has no Codex, so everything runs with Claude only. The real cross-family review and `devline agent` are left out.
- **GitHub.** There is no network: no `gh issue view`, no `gh pr view`, and /forge does not close with a push and a PR. The /land cases use the local branch mode.
- **Plan mode.** `EnterPlanMode` and `ExitPlanMode` do not exist in a run; what is checked is that /forge presents the plan and waits, not that it uses those tools.
- **Worktrees and witnesses.** The sandbox protects `.git/worktrees`, so /land reviews in the checkout or in a temporary copy. That is why the check is that the high finding is in the ledger with its witness marked (`"witness":true`), not that the witness file exists in `.harness-out/witness/`.
- **Repo name.** The workspace of the run is called `cwd`, and that is the `repo` in the ledger of the run.
- **/polish and /calibrate.** No cases yet.

## If Bash cannot write in the workspace

With the temporary folder in `/tmp`, on WSL and in containers that run as root, the sandbox mounts the workspace read-only and `devline trust` fails with `EROFS`: the /land cases fail because the ledger does not exist. To fix it, put the temporary folder outside `/tmp`:

```bash
mkdir -p ~/.cache/devline-evals && TMPDIR=~/.cache/devline-evals claude plugin eval . …
```
