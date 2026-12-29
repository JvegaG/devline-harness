[Español](README.es.md)

# devline-harness

A light software factory for [Claude Code](https://code.claude.com/docs). You ask for a change in your own words. Claude plans it, hands the work to the coding agents you already have, checks the result and brings you a reviewed pull request. **You approve the plan and you keep the merge.**

## What problem it solves

A coding agent works fast, but it also says "done" when it is not, marks its own work kindly and spends tokens reviewing every step. This harness puts four limits around it:

- **No code is written before you approve the plan.** The plan lists numbered acceptance criteria, and they are the contract until the end.
- **"Done" has to be proven.** The checks pass, every criterion has evidence, and lines are broken on purpose to see whether the tests notice.
- **Whoever writes does not review.** The reviewer comes from another model family when you have one, and from a Claude with a clean context when you do not.
- **It never approves or merges.** It gives you findings with evidence and a verdict. It also measures how often each reviewer is right.

It is a *light* factory: it handles one request at a time, without a queue, and one person decides what goes in.

## How it works

```mermaid
flowchart TD
  A["Your request<br/>or a ticket"] --> B["/forge<br/>plan with criteria"]
  B --> C{"You approve<br/>the plan"}
  C --> D["Agents write<br/>by blocks"]
  D --> E["One final check"]
  E -- "fails, up to 4 rounds" --> D
  E --> F["Pull request"]
  F --> G["/land<br/>review and verdict"]
  G --> H{"You decide<br/>the merge"}
```

## Install

You need [Claude Code](https://code.claude.com/docs), Node 22.13 or later and git. To work with pull requests you also need [`gh`](https://cli.github.com), logged in.

```bash
git clone https://github.com/JvegaG/devline-harness ~/devline-harness
bash ~/devline-harness/install.sh
```

The installer links the skills and agents into `~/.claude`, adds two hooks (one protects the tests, the other does not let Claude finish unchecked work) and tells you what is missing. If something with the same name was already there, it keeps a copy.

## Your first request

Open `claude` in your repository and ask for what you need. A ticket is not required:

```text
I need the cart to accept percentage discount coupons, and it must not be
possible to enter an impossible percentage. Do it with the harness.
```

You get a plan and nothing else until you answer. This is part of a real one:

```text
Acceptance criteria
1. applyCoupon(100, 15) returns 85.
2. A percent below 0, above 100, NaN, infinite or not a number throws RangeError.
3. The limits are valid: 0% leaves the total unchanged and 100% returns 0.
…
Do you approve this plan, or would you change anything?
```

With a ticket it works the same way: `/forge #212`.

## The four skills

| Skill | What it does | When |
|---|---|---|
| [`/forge`](docs/en/forge.md) | Turns a request into a checked pull request | Every piece of work |
| [`/land`](docs/en/land.md) | Reviews a pull request and gives a verdict | `/forge` starts it; you can also run it on any PR |
| [`/polish`](docs/en/polish.md) | Improves code that works but is badly written | After the merge, if `/land` scored it below 7 |
| [`/calibrate`](docs/en/calibrate.md) | Measures how far to trust each reviewer | Once a week |

## Providers

Claude is required and always orchestrates. The others are optional: the harness detects what you have installed.

| Provider | Status |
|---|---|
| Claude (Claude Code) | Required |
| GPT (Codex, through its Claude Code plugin) | In use |
| Gemini (Gemini CLI) | Experimental and off: not tried with a real account |
| Grok (Grok Build) | Experimental and off: not tried with a real account |

```mermaid
flowchart TD
  A{"Is another provider<br/>available?"}
  A -- Yes --> B["It writes most blocks"]
  B --> C["Claude reviews"]
  A -- "Yes, but Claude wrote" --> D["The other provider reviews"]
  A -- No --> E["Claude Sonnet writes"]
  E --> F["Claude Opus reviews<br/>with a clean context"]
  F --> G["The verdict says that<br/>both are the same family"]
```

Running out of quota does not stop the work:

```mermaid
flowchart TD
  A["A provider runs out of quota"] --> B["What it left is noted:<br/>files, reason, time"]
  B --> C{"Is another provider<br/>available?"}
  C -- Yes --> D["It continues from there"]
  C -- No --> E["Claude continues from there"]
  D --> F["Same final check"]
  E --> F
```

[Order, exclusions and adding your own](docs/en/providers.md).

## What it can do on your machine

- It runs Claude Code and the other programs with **your** accounts and permissions, and it runs the tests of the repository you point it at. Use it on repositories you trust, or in a sandbox.
- It creates branches, commits and pull requests with your git session. It never approves or merges.
- If a repository brings its own rules in `.harness.json`, they are not used until you see and accept them.
- Your measurements and settings stay in `~/.local/share/devline-harness/`. There is no telemetry. The agents do send code to their providers.

More in [SECURITY.md](SECURITY.md).

## Known limits

- No reviewer has reached a trust level yet, so everything needs your review. [Why](docs/en/measuring-trust.md).
- It is used daily on Linux and WSL. On macOS only the automatic tests run. Windows without WSL is not supported.
- `/polish` and `/calibrate` have no end-to-end tests; `/forge` and `/land` do ([evals](docs/en/evals.md)).
- Several agents working at once need memory: 3 or 4 heavy tasks is the limit it uses.

## Documentation

| Start | Use | Understand |
|---|---|---|
| [Getting started](docs/en/getting-started.md) | [Configuration](docs/en/configuration.md) | [Measuring trust](docs/en/measuring-trust.md) |
| [Troubleshooting](docs/en/troubleshooting.md) | [Providers](docs/en/providers.md) | [Evolution](docs/en/evolution.md) |
| | | [Evals](docs/en/evals.md) |
| | | [Sources](docs/en/sources.md) |

Ideas and failures are welcome in [issues](https://github.com/JvegaG/devline-harness/issues). To change the code, read [CONTRIBUTING.md](CONTRIBUTING.md). License: [MIT](LICENSE).
