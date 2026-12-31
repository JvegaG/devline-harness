# What it can prevent and what it cannot

[Español](../es/limites.md) · [Back to the README](../../README.md)

## Three kinds of rule

| Kind | How strong it is | Example |
|---|---|---|
| **Instruction** | Claude reads it and almost always follows it, but it can forget it in a long session | "Do not merge" |
| **Program** | It does not depend on anyone's memory. It checks and answers yes or no | "The tests are the same ones you approved" |
| **Barrier** | It holds even against someone who tries, as far as you have configured it | A required review on GitHub, or a machine without your credentials |

The harness is made of the first two. **It is not a barrier**: it protects you from mistakes and shortcuts, not from a program that wants to do harm. The barriers are outside, and [here is how to add them](limits.md#if-you-need-a-real-barrier).

## What each piece does

| Piece | When it acts | What it stops | What gets through |
|---|---|---|---|
| Hook on the tests | When Claude or one of its agents edits a file | Changing a frozen acceptance test. During `/polish`, also any file with a usual test name, such as `cart.test.js` or `tests/cart.py` | A change made with a shell command or by another provider. During `/polish`, a test with an unusual name |
| `devline trust checks`, `close` and `preflight` | When the work is checked, closed and published | Going on with a frozen acceptance test that has changed, whoever changed it and however, because they compare it with the commit | The configuration that decides how the tests run, which the review looks at. And the tests of `/polish`: there Claude compares them and drops the version that touched one |
| Hook when finishing | When Claude is about to stop | Saying "finished" with code that has not passed the checks | The fourth time in a row: it lets Claude stop and warns you |
| `devline trust preflight` | Before publishing | Nothing by itself: it warns about secrets, size and repeated code, and Claude has to act on it | A secret with a shape it does not know: there is no warning. It does not search binary files either, but it tells you which ones they are |
| `devline trust record` | When a review arrives | A report without the ten security areas, with too many comments of taste, or that calls old a line of this pull request | A bug the reviewer did not see |
| Optional guards | When Claude Code is about to run a command or open a file, in every session | What you chose: merging with `gh`, opening the usual `.env` files (`.env`, `.env.local`, `.env.production` and a few more) and the keys in `~/.ssh`, `~/.aws` and `~/.gnupg`, or the usual commands that discard work | A secret under any other name, such as `config/credentials.json` or `.env.integration`, and a script that does the same |

## How the hook decides when finishing

```mermaid
flowchart TD
  A["Claude is about to stop"] --> B{"Is there a /forge open<br/>in this session?"}
  B -- No --> Z["It stops"]
  B -- Yes --> C{"Are agents working, is it waiting<br/>for you, or is nothing changed yet?"}
  C -- Yes --> Z
  C -- No --> D{"Has this exact code<br/>passed the checks?"}
  D -- Yes --> Z
  D -- No --> H{"Is a terminal command<br/>still running?"}
  H -- Yes --> I["It stops and warns you:<br/>Work is NOT checked yet"]
  H -- No --> E{"Has it been sent back<br/>3 times in a row?"}
  E -- No --> F["It goes back to work,<br/>and is told what is missing"]
  E -- Yes --> G["It stops and warns you:<br/>Work is NOT checked"]
```

It does not run the tests: it compares the code you have now with the code that passed them. In a very large repository you may notice the wait.

## What is still an instruction

- Not writing code before you approve the plan.
- Not merging, if you do not add the `merge` guard.
- Asking you before unfreezing a test. The reason is saved, and it appears when publishing.
- Asking you before pushing a third time. A program counts them.

## If a hook fails

It blocks nothing: it writes the error and lets the work continue. A broken safety net must not leave you unable to work. To see which ones you have, look for `hooks` in `~/.claude/settings.json`; to take them out, follow [Uninstall](getting-started.md#uninstall).

## If you need a real barrier

- **So that nobody merges without a review:** in the rules of `main` on GitHub, require an approval and allow no exceptions, not even for administrators. Protecting `main` without that does not ask for a review.
- **For code you do not trust, or so that a command cannot touch the rest of your machine:** a container or a virtual machine without your credentials.

The [sandbox of Claude Code](https://code.claude.com/docs/en/sandboxing) helps against carelessness. It is off until you turn it on with `/sandbox`; from then on, commands can only write in your project and in a temporary folder. But its own guide says it is not a security boundary. Claude can ask to run a command outside it, in some modes without asking you, and commands can still read almost all your files.
