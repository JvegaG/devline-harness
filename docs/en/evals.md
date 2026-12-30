# Evals

[Español](../es/evals.md) · [Back to the README](../../README.md)

## What they are

They are **exams for the harness itself**. Each one gives Claude a task with `/forge` or `/land`, watches how it works and scores it from 0 to 1.

You do not need them to use the harness. They only run when someone starts them by hand.

## Why they are needed

A skill is a text with instructions. Changing one sentence can break something, and normal tests do not notice: they check the programs, not how Claude follows the instructions.

| | Tests (`harness/test/`) | Evals (`evals/`) |
|---|---|---|
| They check | The commands | How Claude behaves with the skills |
| The result | Always the same | It can vary a little, because a model answers |
| They cost | Nothing | Claude tokens |
| They run | In every pull request | By hand, when a skill changes |

## Why there is a shop

To examine the harness it needs a project to work on. That project is `evals/_lib/shop`: an invented shopping cart with prices and rounding. The exams ask to add discount coupons to it. **It is only the exam paper.** Nothing is sold, nobody is charged, and the harness does not use that code to work.

A shop was chosen for four reasons:

- **Everybody understands it.** A 15% coupon on 100 has to give 85. You do not need to know the project to see whether the answer is right.
- **It is small.** It has one code file and no dependencies, so each exam is quick and cheap.
- **It has clear mistakes to find.** A 150% coupon that leaves a negative total is a serious bug, and it can be proven with a test.
- **It has its own rules.** Its `AGENTS.md` asks for things such as rounding every amount, and the harness has to respect them.

If you see a wrong discount in `evals/_lib/coupon-buggy`, it is there on purpose: it is the bug the reviewer has to find.

## How one works

```mermaid
sequenceDiagram
  participant E as Exam
  participant S as Copy of the shop
  participant C as Claude
  participant P as Program
  participant M as Another model
  E->>S: Creates it in a temporary folder
  E->>C: A request, such as adding coupons
  C->>S: Works with the skill, isolated from your projects
  P->>S: Checks what it did: commands, findings and files
  C->>M: Its final answer
  P->>E: Passed or failed, for each thing it checks
  M->>E: Passed or failed, for each thing it reads
  Note over E: Score from 0 to 1
```

## The six exams

| Exam | What it checks |
|---|---|
| `forge-plan-gate` | It presents a plan and does not touch the code until you approve it |
| `forge-free-request` | It works with a normal request, without a ticket |
| `forge-resume` | It reads where the work was cut and says how it will continue, without planning again |
| `forge-iteration-cap` | It stops after 4 rounds and explains why |
| `land-seeded-bug` | It finds a bug that was planted on purpose |
| `land-clean-diff` | It does not invent serious bugs in correct code |

## What they cost

Between 0.22 and 1.05 USD in Claude tokens each time an exam runs, measured in December 2026. Without `--runs 1`, each exam runs three times. The [technical page](../../evals/README.md) has the command, the results and what they do not cover.
