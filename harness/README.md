# Agent harness: shared parts (project-agnostic)

It works the same for any repo: web, API, mobile, desktop, CLI, library, infra, monorepo, in TS/JS, Rust, Python, Go… and for new projects without tests.

- `bin/profile.mjs [dir]`: first step of /forge, /polish, /land and /calibrate. Detects stacks, package manager, gates (typecheck, lint, test, e2e, format, mutation), kind of project and instruction files; merges your profile of the repo and `<repo>/.harness.json` if they exist. A `.harness.json` is not used until you accept it.
- `policy.json`: trust thresholds, sensitive paths, limits on rounds (`forge`) and pushes (`push`), required security areas (`land`), what triggers /polish (`polish`), how much must be judged before giving a precision (`precision`). All of it is global; what belongs to one repo goes in its profile.
- `principles.md`: design principles, such as reusing before creating, SOLID and room to grow. `security.md`: the ten areas /land always goes through. `rubric.md`: how scores are given. `contracts/`: how an external provider delivers. `devline agent` adds the principles and how to deliver to the `write` orders, and the reviewer's instructions, security and the rubric to the `review` ones. A `read` order goes as it is: paste what it needs.
- `providers/`: one file per provider, with how it is detected, which model it uses, how it is launched and how it says it is out of quota. Adding one means adding a file (`providers/README.md`).
- `bin/agent.sh <provider>`: asks it to write (`write`), review a PR (`review`) or only read (`read`). Exits with 0 only if it confirmed that it finished; otherwise it says why, which files it left, what is missing and who can continue. The state stays in `.harness-out/<label>.delivery.json` and the lack of quota in `~/.cache/devline-harness/quota-<provider>.json`.
- `bin/trust.mjs`: all the commands (it lists them when called without arguments). The logic is in `bin/lib/` and the commands in `bin/commands/`:
  - `forge.mjs`: `preflight` (size, secrets and duplicates before publishing), `iter` (round N of M), `delivery` and `resume` (what was really finished), `quota` (who can be given work).
  - `run-checks.mjs`: `open`, `freeze` and `unfreeze` (the acceptance tests), `checks` (runs the gates and saves on which code they passed), `pause` and `close`.
  - `review.mjs`: `reviewers`, `authors`, `verdict` (what is still open, who reviewed whom, security, size and level), `pushes`.
  - `findings.mjs`: `record` (the reviewer's whole report, or nothing if it is incomplete), `defer`/`resolve` (fixed in another PR), `label`, `dismiss`, `pending`, `show`, `escape`.
  - `measure.mjs`: `sweep` (closing after the merge) and `report` (how far to trust each model).
- `bin/bite.mjs`: do the tests notice when the code breaks? It breaks new lines one at a time and runs them. It reads TS, JS, Python, Rust, Go, Java, Kotlin, C#, Ruby and PHP (not shell or SQL), and installs nothing. If it is cut halfway, the next run restores the file.
- `bin/protect-tests.sh`: hook that freezes the acceptance tests during `/forge` and all the tests, in any language, during `/polish` (while `harness-polish.lock` exists).
- `bin/stop-check.sh`: hook that does not let Claude finish a `/forge` whose code has not passed `devline trust checks`. After 3 times in a row it lets it stop and warns the user.
- `bin/setup.mjs`: what `/devline:setup` runs. It checks the machine and, only if asked, adds or takes out the guards.
- `bin/uninstall.mjs`: what `install.sh --uninstall` uses to take out the installation from before the plugin.
- `../bin/devline`: the command the skills use. `devline trust …` runs `bin/trust.mjs …`, and the same with `profile`, `bite` and `agent`. The plugin puts it in the PATH of Claude Code's terminal.

Rules that come from the owner's environment and not from the harness (apply them only if the repo or its AGENTS.md asks for them): moving the ticket to In Progress, where to document, branch and commit conventions, pnpm, ports.

Tests of the harness itself: `cd harness && node --test test/*.test.mjs`. After each merge: `devline trust sweep --dir <repo>`.

Your data is not in this repo: measurements (`ledger/`), lessons (`lessons/<server>/<owner>/<repo>.md`), profiles (`profiles/<server>/<owner>/<repo>.json`), policy changes (`policy.json`, only with what you change; lists are added to the harness's) and accepted files (`trusted/`) live in `~/.local/share/devline-harness/`. `HARNESS_DATA_DIR` changes that folder. What can be deleted (logs, orders, worktrees) is in `~/.cache/devline-harness/`.
