# Troubleshooting

[Español](../es/problemas.md) · [Back to the README](../../README.md)

Start with `/devline:setup`: it says what is missing on your machine and how to fix it.

## Installing

| What you see | What to do |
|---|---|
| It does not know `--marketplace`, or does not find the plugin | Update Claude Code with `claude update`: 2.1.275 or later is needed |
| "Node 22.13 or later is needed" | Install or update Node, and open a new session of `claude` |
| "each one runs twice" | You used the harness before it was a plugin, and those hooks are still there. [How to take them out](migrating.md) |
| `devline: command not found` | You are in your own terminal. Write it inside `claude`, with `!` in front: `! devline setup` |
| "git has no name and email for you" | Write the two `git config` commands it shows, with your details. Without them git refuses to commit |
| The guards are still there after uninstalling the plugin | Install it again and write `! devline setup --remove-guards`, or remove those lines from `permissions.deny` in `~/.claude/settings.json` |

## The skills do not appear

Write `/reload-plugins`, or close and open `claude`. If they are still missing, write `/plugin`, go to **Installed** and check that `devline` is there and turned on.

If `/forge` runs something else, you have a skill or command of your own with that name, in `~/.claude` or in the `.claude` folder of the repository, and yours goes first. `/devline:setup` says which file it is. The full name always runs the plugin's: `/devline:forge`. The same happens with the other three.

## A provider is not used

```text
! devline trust quota
```

| It says | Why |
|---|---|
| "is not installed on this machine" | The program is not on the `PATH`. For GPT, the Codex plugin for Claude Code is missing, even if `codex` works. [How to add it](providers.md#add-gpt) |
| "out of quota until …" | It will be used again then. `! devline trust quota --clear` to try now |
| "experimental, off" | Add it to `providers.order`, [in your settings](providers.md#choose-the-order) |
| It does not appear | It is in `providers.exclude`, or it is experimental and is not installed |

## The work stops

| What you see | What to do |
|---|---|
| It was cut or you closed it | `/forge --resume <run>`. [Where to find the run](forge.md#how-to-resume-it) |
| It used its 4 rounds | Read what blocks it. Often a criterion is badly written |
| "the tests already fail … without breaking anything" | The tests were not green, or take longer than the limit. Use a faster command |

## The machine runs out of memory

Each agent and each test suite takes memory. Ask for fewer things at once, and do not run two `/forge` on the same machine if it has little memory.

## The ledger is broken

"line N of the ledger is broken" means that line was cut. Make a copy of `~/.local/share/devline-harness/ledger/events.jsonl` and remove only that line.

## None of this helps

Open an [issue](https://github.com/JvegaG/devline-harness/issues) with the command, the message and your system. Remove keys, paths and the names of private repositories first. If it is a security failure, [report it in private](../../SECURITY.md).
