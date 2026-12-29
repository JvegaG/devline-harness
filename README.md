[Español](README.es.md)

# devline-harness

It makes [Claude Code](https://code.claude.com/docs) work with a method. You ask for a change in your own words. Claude plans it, shares out the work, checks the result and brings you a reviewed pull request. **You approve the plan and you decide the merge.**

With Claude Code alone it already works. If you also have GPT, it shares the work with it.

## What problem it solves

A coding agent works fast, but it also says "done" when it is not, and marks its own work kindly. A *harness* is what you put around it so that its work can be trusted: rules, checks and limits. This one puts four:

- **No code is written before you approve the plan.** The plan lists numbered acceptance criteria, and they are the contract until the end.
- **"Done" has to be proven.** The tests and the other checks of your repository pass, and each criterion has a test or another proof. The harness also breaks some of the new lines on purpose, sees whether the tests notice, and puts them back.
- **Whoever writes does not review.** The reviewer took no part in the work, and it comes from another model family when you have one. [What it receives, and what that does not solve](docs/en/land.md#every-reviewer-starts-from-zero).
- **The harness never approves or merges.** It gives you the problems found, with evidence, and tells you whether it sees the change ready. It also measures how often each reviewer is right.

It handles one request at a time, without a queue. It also spends more than asking Claude directly, because it plans, tests and reviews: for a change of two lines you can check at a glance, it is not worth it.

## How it works

```mermaid
sequenceDiagram
  actor You
  participant C as Claude
  participant W as Agents that write
  participant K as Checks
  participant R as Reviewer
  You->>C: A request or a ticket
  C->>You: Plan with numbered criteria
  You->>C: You approve it
  opt If the criteria can be tested automatically
    C->>W: One acceptance test per criterion
    Note over W,K: Running them has to fail,<br/>and then they are frozen
  end
  C->>W: The code, in blocks of related files
  loop Up to 4 rounds. If the last one fails, it stops and asks you
    W->>K: Finished work
    K->>W: What fails, to fix only that
  end
  C->>C: Creates the pull request
  C->>R: The change, the criteria and the rules of your repository
  R->>C: Findings with evidence
  C->>C: Fixes the serious ones, and they are reviewed again
  C->>You: Verdict: is it ready, and what is still open
  Note over You: You decide the merge
```

The words you will see:

| Word | What it means here |
|---|---|
| Skill | Instructions Claude Code loads when you write a command, such as `/forge` |
| Agent | A Claude, or another program such as GPT, that does one part of the work and reports back |
| Checks | The commands of your own repository: types, style and tests. The harness finds them |
| Hook | A small program Claude Code runs by itself at certain moments. It can stop an action |
| Frozen | That test does not change unnoticed: a hook stops Claude from editing it, and another check notices if anyone else did. To unfreeze it, Claude has to ask you and write down why. [What that does not cover](docs/en/limits.md) |

## Install

You need [Claude Code](https://code.claude.com/docs), Node 22.13 or later and git. To work with pull requests you also need [`gh`](https://cli.github.com), logged in.

```bash
git clone https://github.com/JvegaG/devline-harness ~/devline-harness
bash ~/devline-harness/install.sh
```

The installer links the skills and agents into `~/.claude`, adds two hooks (one protects the tests, the other does not let Claude finish unchecked work) and tells you what is missing. If something with the same name was already there, it keeps a copy next to it and tells you the name. [How to uninstall it](docs/en/getting-started.md#uninstall).

## Your first request

Open `claude` in your repository, ask for what you need and say that you want it "with the harness". A ticket is not required:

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

You can also use the command: `/forge I need…`, or `/forge #212` for an issue on GitHub.

## The four skills

| Skill | What it does | When |
|---|---|---|
| [`/forge`](docs/en/forge.md) | Turns a request into a checked pull request | Every piece of work |
| [`/land`](docs/en/land.md) | Reviews a pull request and gives a verdict | `/forge` starts it; you can also run it on any PR |
| [`/polish`](docs/en/polish.md) | Improves code that works but is badly written | After the merge, if `/land` gave the code less than 7 out of 10 |
| [`/calibrate`](docs/en/calibrate.md) | Measures how far to trust each reviewer | Once a week |

## Providers

Claude is required: it plans and shares out the work. The others are optional, and the harness detects what you have installed. The experimental ones do not take part until you turn them on in your settings.

| Provider | Status |
|---|---|
| Claude (Claude Code) | Required |
| GPT (Codex, through its Claude Code plugin) | In use |
| Gemini (Gemini CLI) | Experimental and off: not tried with a real account |
| Grok (Grok Build) | Experimental and off: not tried with a real account |

```mermaid
flowchart TD
  A{"Is another provider<br/>available?"}
  A -- Yes --> B{"Who wrote the code?"}
  B -- "Almost all, the other provider" --> C["Claude reviews"]
  B -- "Almost all, Claude" --> D["The other provider reviews"]
  B -- "A mix, or it touches<br/>something sensitive" --> G["Two reviewers, and neither<br/>sees what the other says"]
  A -- No --> E["Claude Sonnet writes and<br/>Claude Opus reviews"]
  E --> F["The verdict says that<br/>both are the same family"]
```

If another provider runs out of quota, the work goes on. If it is Claude, it stops, because it is the one that directs: what was done is saved, and you continue later with `/forge --resume`.

```mermaid
flowchart TD
  A["GPT or another provider<br/>runs out of quota"] --> B["What it left is noted:<br/>files, reason, time"]
  B --> C{"Is another provider<br/>available?"}
  C -- Yes --> D["It continues from there"]
  C -- No --> E["Claude continues from there"]
  D --> F["Same final check"]
  E --> F
```

[Order, exclusions and adding your own](docs/en/providers.md).

## What it can do on your machine

- It runs Claude Code and the other programs with **your** accounts and permissions, and it runs the tests of the repository you point it at. Use it on repositories you trust, or in a container or virtual machine.
- It creates branches, commits and pull requests with your git session. It never approves or merges. That is an instruction, not a lock: [what a program really prevents](docs/en/limits.md).
- A repository can bring its own rules in `.harness.json`, such as which command runs its tests. They are not used until you see and accept them.
- Your measurements and settings stay in `~/.local/share/devline-harness/`. There is no telemetry. The agents do send code to their providers.

More in [SECURITY.md](SECURITY.md).

## Known limits

- The harness measures how far each reviewer can be trusted, and none has passed the minimum yet. Until then, everything needs your review. [Why](docs/en/measuring-trust.md).
- It is used daily on Linux and WSL. On macOS only the tests of the harness itself have run, not real work. Windows without WSL is not supported.
- `/forge` and `/land` have exams that check how Claude behaves with them ([evals](docs/en/evals.md)). `/polish` and `/calibrate` do not have them yet.
- We have not measured how much a complete piece of work costs, from the request to the verdict.
- Several agents at once need memory. It does not launch more than 3 or 4 heavy tasks, such as a complete test suite, at the same time.

## Documentation

| Start | Use | Understand |
|---|---|---|
| [Getting started](docs/en/getting-started.md) | [Configuration](docs/en/configuration.md) | [Measuring trust](docs/en/measuring-trust.md) |
| [Troubleshooting](docs/en/troubleshooting.md) | [Providers](docs/en/providers.md) | [What it can prevent](docs/en/limits.md) |
| | | [Evolution](docs/en/evolution.md) |
| | | [Evals](docs/en/evals.md) |
| | | [Sources](docs/en/sources.md) |

Ideas and failures are welcome in [issues](https://github.com/JvegaG/devline-harness/issues). To change the code, read [CONTRIBUTING.md](CONTRIBUTING.md). License: [MIT](LICENSE).
