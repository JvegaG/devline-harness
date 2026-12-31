# Configuration

[Español](../es/configuracion.md) · [Back to the README](../../README.md)

## Where everything is

| Folder | What it holds | Can it be deleted? |
|---|---|---|
| `~/.claude/plugins/` | The code. Claude Code manages this folder | Not by hand: [uninstall the plugin](getting-started.md#uninstall) |
| `~/.local/share/devline-harness/` | Your measurements, lessons, profiles and settings | No: they are only there |
| `~/.cache/devline-harness/` | Logs, orders, working folders | Yes, with nothing running |
| `<repo>/.harness-out/` | State and reports of each piece of work | When the work is finished |

`HARNESS_DATA_DIR` changes the second one. The harness sends no telemetry. But the agents do read some of this: the lessons of a repository and the orders go to the provider that does the work. Do not write secrets in them.

## Your settings

`~/.local/share/devline-harness/policy.json` holds only what you change. The rest comes from [`harness/policy.json`](../../harness/policy.json), which has notes on most groups.

```json
{
  "forge": { "maxIterations": 3 },
  "push": { "maxPerPr": 3 },
  "alwaysHuman": ["src/pricing/**"]
}
```

| Value | Default | What it does |
|---|---|---|
| `forge.maxIterations` | 4 | Rounds before stopping |
| `forge.switchStrategyAfter` | 2 | Fixes in a row before changing who does it |
| `push.maxPerPr` | 2 | Pushes with changes per pull request |
| `land.maxStyleFindings` | 5 | Comments of taste accepted in each review. It can only be lowered |
| `polish.triggerBelow` | 7 | Score below which `/polish` is recommended |
| `alwaysHuman` | access, payments, migrations, CI, dependencies… | Paths a person always reviews. Yours are added |

A misspelled name stops the command instead of being ignored.

## One repository

The harness detects the language, the commands and the kind of project. For what cannot be detected, create a profile in `~/.local/share/devline-harness/profiles/github.com/<owner>/<repo>.json`. Write the owner and the repository **in lowercase**, even if GitHub shows capitals; otherwise the profile is not found:

```json
{
  "acceptance": { "startCmd": "npm run dev", "baseUrl": "http://localhost:3000" },
  "stacks": [{ "dir": ".", "gates": { "test": "npm run test:unit" } }]
}
```

[All the keys](../../harness/profiles/README.md).

## Rules that come with the repository

A repository can carry a `.harness.json` with the same keys. Someone else may have written it and it can contain commands, so **nothing in it is used until you see it all and accept it**. You are asked again if it changes. The only exception is a rule that asks for more human review.

## Your team's rules

The harness reads `AGENTS.md` and `CLAUDE.md`, and they win over its defaults: branch names, commit style, where to document.
