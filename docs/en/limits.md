# What it can prevent and what it cannot

[Español](../es/limites.md) · [Back to the README](../../README.md)

## Three kinds of rule

| Kind | How strong it is | Example |
|---|---|---|
| **Instruction** | Claude reads it and almost always follows it, but it can forget it in a long session | "Do not merge" |
| **Program** | It does not depend on anyone's memory. It checks and answers yes or no | "The tests are the same ones you approved" |
| **Barrier** | It cannot be crossed even on purpose | The rules of `main` on GitHub, or a sandbox |

The harness is made of the first two. **It is not a barrier**: it protects you from mistakes and shortcuts, not from a program that wants to do harm. The barriers belong to GitHub and to Claude Code, and [here is how to add them](limits.md#if-you-need-a-real-barrier).

## What each piece does

| Piece | When it acts | What it stops | What gets through |
|---|---|---|---|
| Hook on the tests | When Claude or one of its agents edits a file | Changing a frozen acceptance test, or any test during `/polish` | A change made with a shell command or by another provider |
| `trust.mjs checks`, `close` and `preflight` | When the work is checked, closed and published | The same, whoever did it and however they did it, because they compare with the commit | The configuration that decides how the tests run. The review looks at it |
| Hook when finishing | When Claude is about to stop | Saying "finished" with code that has not passed the checks | The fourth time in a row: it lets Claude stop and warns you |
| `trust.mjs preflight` | Before publishing | Nothing by itself: it warns about secrets, size and repeated code, and Claude has to act on it | A secret with a shape it does not know, or inside a binary file: those it only names |
| `trust.mjs record` | When a review arrives | A report without the ten security areas, with too many comments of taste, or that calls old a line of this pull request | A bug the reviewer did not see |
| Optional guards | On every command of every session | Merging, opening secrets or discarding work, depending on what you chose | A script that does the same under another name |

## How the hook decides when finishing

```mermaid
flowchart TD
  A["Claude is about to stop"] --> B{"Is there a /forge open<br/>in this session?"}
  B -- No --> Z["It stops"]
  B -- Yes --> C{"Are agents working, or is it<br/>waiting for you?"}
  C -- Yes --> Z
  C -- No --> D{"Has this exact code<br/>passed the checks?"}
  D -- Yes --> Z
  D -- No --> E{"Has it been sent back<br/>3 times in a row?"}
  E -- No --> F["It goes back to work,<br/>and is told what is missing"]
  E -- Yes --> G["It stops and warns you:<br/>Work is NOT checked"]
```

It does not run the tests: it only looks at what was saved, so you do not notice it.

## What is still an instruction

- Not writing code before you approve the plan.
- Not merging, if you do not add the `merge` guard.
- Asking you before unfreezing a test. The reason is saved, and it appears when publishing.
- Asking you before pushing a third time. A program counts them.

## If a hook fails

It blocks nothing: it writes the error and lets the work continue. A broken safety net must not leave you unable to work. To see which ones you have, look for `hooks` in `~/.claude/settings.json`; to take them out, follow [Uninstall](getting-started.md#uninstall).

## If you need a real barrier

- **So that nobody merges without review:** protect `main` in the settings of your repository on GitHub. It also works against an agent with your session.
- **So that a command cannot touch the rest of your machine:** the [sandbox of Claude Code](https://code.claude.com/docs/en/sandboxing).
- **For code you do not trust:** a virtual machine or a container without your credentials.
