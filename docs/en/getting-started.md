# Getting started

[Español](../es/primeros-pasos.md) · [Back to the README](../../README.md)

## Before you install

| You need | What for |
|---|---|
| Claude Code, logged in | It orchestrates. Without it nothing runs |
| Node 22.13 or later | The harness's commands |
| git | Branches, and knowing whether the code changed |
| `gh`, logged in (optional) | Pull requests and tickets on GitHub |
| `gitleaks` (optional) | A second look for secrets before publishing |
| Codex and its Claude Code plugin (optional) | So that GPT can write and review. [How to add it](providers.md#add-gpt) |

## Install

Open `claude` in any folder and write:

```text
/plugin install devline --marketplace JvegaG/devline-harness
```

If it says "Add marketplace?", press `y`. If it asks where, choose "Install for you (user scope)". It is ready when it says `Installed devline. Plugin is now active`. It needs Claude Code 2.1.275 or later; to update it, `claude update`.

### Optional guards

The harness never merges, but that is an instruction. If you want Claude Code itself to refuse, add one or more groups of rules:

| Group | What it refuses |
|---|---|
| `merge` | Merging a pull request with `gh` |
| `secrets` | Opening the usual `.env` files, SSH keys and AWS or GPG credentials |
| `discard` | Commands that throw away uncommitted work, such as `git reset --hard` or `git clean` |

Installing the plugin does not add them: you choose. Ask with `/devline:setup guards merge,secrets`, or write it yourself inside `claude`:

```text
! devline setup --guards                 # shows the rules, changes nothing
! devline setup --guards merge,secrets   # adds those two groups
! devline setup --remove-guards          # takes out the ones it added
```

They are saved in `~/.claude/settings.json`, and a copy of how it was is kept next to it. They work at once, also in the session you have open. They apply to every session of Claude Code on your machine, not only to the harness, so none is added unless you ask. They look at the text of the command: a script that does the same gets through. [What they do not cover, and how to add a real barrier](limits.md).

## Check that it works

In a session of `claude`, write `/devline:setup`. It changes nothing. It tells you whether you can start, and how to fix what is missing:

| It looks at | If it is missing |
|---|---|
| Node and git | You cannot start: fix it first |
| Whether git knows your name and email | Git refuses to commit. It is a `✗` inside a repository and a `⚠` outside one, because you may have it set in each repository |
| `gh` and its session | You can work, but without pull requests or issues on GitHub |
| `gitleaks` | The harness looks for secrets on its own, without the second look |
| Who can work besides Claude | Claude writes and reviews |
| The optional guards | None is on |
| Commands or skills of yours with the same name as the harness's | It only appears if there is one. Yours goes first, and the harness's is `/devline:<name>` |

The `!` at the start of a line runs it as a command, without Claude: `! devline setup` shows the same.

Now see what the harness understands of your repository:

```text
! devline profile ~/code/shop
```

```text
## . · js · lib · npm
- install: npm ci
- lint: npm run lint
- test: npm run test
```

The `devline` command only exists inside Claude Code: in your own terminal it is not found. The commands shown there are the **gates**: the automatic checks a change has to pass. If one is wrong, [correct it in your profile](configuration.md).

## Your first piece of work

1. Open `claude` in the repository.
2. Ask for something small: "I need X, do it with the harness".
3. Read the plan. Check the acceptance criteria above all, because the work is measured against them. Ask for changes or approve it.
4. Wait. If something needs your decision, it asks.
5. Read the verdict of `/land` and decide the merge.

## What you will see

| Word | What it means |
|---|---|
| Acceptance criterion | Something you can observe that must be true at the end |
| Gate | An automatic check: types, style, tests |
| Round | One final check and the fixes it asks for. There are 4 at most |
| Witness | A test that fails because of the bug the reviewer reports |
| Ledger | The file where findings and scores are saved, on your machine |
| N0, N1, N2 | How far a reviewer can be trusted, from measured data |

## Uninstall

If you added guards, take them out first, inside `claude`: `! devline setup --remove-guards`. Without the plugin that command no longer exists.

Then, in your terminal, outside `claude`:

```bash
claude plugin uninstall devline@devline
claude plugin marketplace remove devline
```

Your data is in `~/.local/share/devline-harness/`: delete it only if you do not want your measurements. The logs and temporary files are in `~/.cache/devline-harness/`, and you can delete them.
