# /polish: make it well written

[Español](../es/polish.md) · [Back to the README](../../README.md)

## What it is for

It improves a module that works but is hard to read or change, without touching its behaviour. Keeping the code as it was is a valid result.

```mermaid
flowchart TD
  A["Module with a score<br/>below 7"] --> B["Tests are frozen"]
  B --> C["Candidate from<br/>another provider"]
  B --> D["Candidate from Sonnet"]
  C --> E["Gates"]
  D --> E
  E --> F["A judge compares each one with<br/>the current code, in both orders"]
  F -- "wins in both" --> G["Another family confirms"]
  F -- "does not win" --> H["The current code stays"]
  G --> I["You vote without knowing<br/>who wrote what"]
  I --> J["Its own pull request"]
```

## When to use it and when not

Use it after the merge, when `/land` scores a module below 7 or `/calibrate` proposes it. Do not use it to add behaviour, on code without tests, or while another branch is changing the same module.

## Example

```text
/polish main src/cart
```

1. It takes the score and the deductions `/land` left, such as "`src/cart/index.js:40`: three copies of the same rounding".
2. Two agents fix those deductions, each in its own folder.
3. The candidates that fail a gate or touch a test are dropped.
4. A judge compares each one with the current code twice, changing which comes first. Judges tend to prefer a position, so a candidate only passes if it wins both times.

There is no example with real output here: this skill has no test case yet.

## What it will ask you

- A blind vote: "which one is better written: 1, 2 or the same?". It takes about two minutes and is the only way to know whether the judges think like you.
- A ticket, only if your repository requires one per branch.

## What can go wrong

| What you see | What it means | What to do |
|---|---|---|
| It stops at the start | The tests of `main` are not green | Fix them first |
| "the base wins" | No candidate was clearly better | Nothing: it is a valid result |
| An edit to a test is blocked | The hook is protecting the tests | Nothing: it is meant to happen while `/polish` runs |
| Tests still blocked afterwards | It was cut and left its lock | `rm "$(git rev-parse --git-common-dir)/harness-polish.lock"` |

## How to resume it

It has no saved state. If it is cut, remove the lock, delete the `polish/*` branches and their folders in `~/.cache/devline-harness/wt/`, and start again. Your code has not changed: everything happens in separate folders.
