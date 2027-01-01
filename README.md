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

### 1. What you need

| You need | How to check it | What for |
|---|---|---|
| [Claude Code](https://code.claude.com/docs) 2.1.275 or later, logged in | `claude --version` | It does the work |
| [Node](https://nodejs.org) 22.13 or later | `node -v` | The harness's own programs |
| git | `git --version` | Branches, and knowing what changed |
| [`gh`](https://cli.github.com), logged in | `gh auth status` | Only for pull requests and issues on GitHub |

It is used on Linux and on Windows with WSL. On macOS it has been [tested less](#known-limits).

### 2. Install the plugin

The harness is a Claude Code plugin. Open `claude` in any folder and write:

```text
/plugin install devline --marketplace JvegaG/devline-harness
```

It can ask you two things. If it says "Add marketplace?", press `y`. If it shows the plugin and where to install it, leave "Install for you (user scope)" and press Enter. When it finishes you will see `Installed devline. Plugin is now active`.

This is what you have now:

- **Four commands** to ask for work: `/forge`, `/land`, `/polish` and `/calibrate`. And `/devline:setup`, which checks your machine.
- **Two hooks.** One protects the tests you approved, and the other does not let Claude finish unchecked work. They only act while the harness is working.
- **Six agents** that the commands start when they need them. You do not call them.

Installing it does not touch your repositories or your permissions.

### 3. Check that it works

In that same session, write:

```text
/devline:setup
```

It looks at your machine, changes nothing, and Claude tells you what is missing and how to fix it. If you prefer to see it without Claude, write `! devline setup`:

```text
What it needs
  ✓ Node 24.3.0
  ✓ git 2.43.0

Optional
  ✓ gh 2.60.1, logged in
  · gitleaks is not installed. …

Who can work
  gpt: Codex is not installed on this machine. …
  Only Claude: Claude writes and reviews

Optional guards
  · none. To see what they do: devline setup --guards

Ready. In your repository, write: /forge <what you need>
```

`✓` is fine, `✗` has to be fixed before you start, `⚠` is worth a look and `·` is optional. With only Claude you can already work.

If something fails, look in [Troubleshooting](docs/en/troubleshooting.md).

## Your first request

Open `claude` in your repository, ask for what you need and say that you want it "with the harness". A ticket is not required:

```text
I need the cart to accept percentage discount coupons, and it must not be
possible to enter an impossible percentage. Do it with the harness.
```

While it looks at your repository, Claude Code can ask for your permission to run commands such as `devline trust` or `git status`. That is normal: option 2 lets you accept them once and not be asked again.

Then you get a plan, and nothing is written until you answer. This is part of a real one:

```text
Acceptance criteria
1. applyCoupon(100, 15) returns 85.
2. A percent below 0, above 100, NaN, infinite or not a number throws RangeError.
3. The limits are valid: 0% leaves the total unchanged and 100% returns 0.
…
Do you approve this plan, or would you change anything?
```

You can also use the command: `/forge I need…`, or `/forge #212` for an issue on GitHub.

This is what happens next:

1. **You approve the plan**, or ask for changes. Look above all at the criteria: the work is measured against them.
2. **Claude works on its own.** It writes the tests and the code, checks them and opens the pull request. If something needs your decision, it stops and asks.
3. **You read the verdict**: what the reviewer found, what is fixed and what is still open.
4. **You decide the merge.** The harness never does it.

## The four commands

| Command | What it does | When |
|---|---|---|
| [`/forge`](docs/en/forge.md) | Turns a request into a checked pull request | Every piece of work |
| [`/land`](docs/en/land.md) | Reviews a pull request and gives a verdict | `/forge` starts it; you can also run it on any PR |
| [`/polish`](docs/en/polish.md) | Improves code that works but is badly written | After the merge, if `/land` gave the code less than 7 out of 10 |
| [`/calibrate`](docs/en/calibrate.md) | Measures how far to trust each reviewer | Once a week |

Each one also has a full name, such as `/devline:forge`, and that is how the menu shows it. You only need it if you already have a skill of your own with the same name: the short one runs yours.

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

If another provider runs out of quota, the work goes on. If it is Claude, it stops, because it is the one that directs: what was done is saved, and you continue later with [`/forge --resume <run>`](docs/en/forge.md#how-to-resume-it).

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

## Update and uninstall

In your terminal, outside `claude`:

| To | Write |
|---|---|
| Update | `claude plugin marketplace update devline` and then `claude plugin update devline@devline` |
| Turn it off for a while | `claude plugin disable devline@devline` (and `enable` to turn it on again) |
| Uninstall | `claude plugin uninstall devline@devline` and then `claude plugin marketplace remove devline` |

Then open a new session of `claude`, or write `/reload-plugins` in the one you have open.

To have it update by itself, write `/plugin` in `claude`, go to **Marketplaces**, choose `devline` and turn on auto-update.

If you added the [optional guards](docs/en/getting-started.md#optional-guards), take them out **before** uninstalling, with `! devline setup --remove-guards` inside `claude`.

Your measurements and settings are not in the plugin, so they stay when you update or uninstall it. To delete them too, delete `~/.local/share/devline-harness/`. The logs and temporary files are in `~/.cache/devline-harness/`, and you can delete that folder whenever nothing is running.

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

Ideas and failures are welcome in [issues](https://github.com/JvegaG/devline-harness/issues). What changes in each version is in the [changelog](CHANGELOG.md). To change the code, read [CONTRIBUTING.md](CONTRIBUTING.md). License: [MIT](LICENSE).
