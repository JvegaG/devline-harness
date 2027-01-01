# /calibrate: measure trust

[Español](../es/calibrate.md) · [Back to the README](../../README.md)

## What it is for

It answers "how far can I trust this reviewer?" with data. [Measuring trust](measuring-trust.md) explains the numbers.

```mermaid
sequenceDiagram
  actor You
  participant C as Claude
  participant L as Ledger
  participant R as Reviewer
  You->>C: sweep
  C->>L: Merged pull requests: what was fixed and what got through
  You->>C: label
  C->>You: A few findings, with their code
  You->>L: Whether the reviewer was right
  You->>C: seed
  C->>R: A branch with known bugs, planted on purpose
  R->>C: Its findings, without knowing what was planted
  C->>You: Which ones match the planted bugs
  C->>L: How many it found
  You->>C: report
  L->>You: Level N0, N1 or N2, and what is missing for the next one
```

## When to use it and when not

Once a week, for about five minutes. It says nothing useful in the first days: it needs findings to measure.

## Example

```text
/calibrate sweep ~/code/shop
/calibrate label
/calibrate seed ~/code/shop
/calibrate report
```

- **`sweep`** goes through the merged pull requests. It marks which findings were addressed and proposes *escapes*: bugs that got past the review and were fixed within the next 7 days.
- **`label`** shows you a few findings with the code as it was. You answer `valid`, `false` or `style`.
- **`seed`** plants known bugs in a branch that is thrown away and counts how many the reviewer finds.
- **`report`** shows the table, with the column "What is missing" for the next level.

With nothing measured yet, the real answer is:

```text
Empty ledger: there are no measurements yet.
```

## What it will ask you

- Your labels. Claude does not label for you, because it would be marking its own exam.
- To confirm each escape.
- To confirm which planted bugs were found.

## What can go wrong

| What you see | What it means | What to do |
|---|---|---|
| "not measured" in precision | You have judged too few findings | `/calibrate label` |
| `seed` is postponed | Only Claude is available: planting and finding would be the same family | Repeat it when there is another provider |
| N0 after weeks | Planted bugs or labels are missing | Look at "What is missing" |

## How to resume it

Each answer is saved at once. Run the same command and it continues with what is left.
