# /land: review, without approving

[Español](../es/land.md) · [Back to the README](../../README.md)

## What it is for

It reviews a pull request, or a local branch, and gives you findings you can verify and a verdict. **It never approves or merges.**

```mermaid
sequenceDiagram
  actor You
  participant C as Claude
  participant K as Program
  participant R as Reviewer
  C->>K: The pull request
  K->>C: Size, secrets and repeated code
  C->>R: Diff, criteria, rules and checked facts
  Note over R: It does not see the conversation<br/>or the author's opinion
  R->>C: Findings with evidence
  opt A serious one comes without a test that proves it
    C->>C: Writes it, if it can run here
  end
  C->>K: The complete report
  K->>C: Rejected if something is missing
  opt A high or medium finding is open
    C->>C: Local fixes
    C->>R: What was fixed and the earlier findings
    R->>C: What is solved and what broke
  end
  C->>You: Verdict and findings
  Note over You: You decide the merge
```

## When to use it and when not

`/forge` starts it by itself. Run it by hand on pull requests made without the harness. It is not worth it for a text change with no code.

## Example

```text
/land 231
/land 231 --reviewer gpt
/land feat/7-coupon
```

A real report on a branch with a bug planted on purpose, shortened:

```text
NOT eligible: two of the four acceptance criteria fail, and three high or medium
findings are open. You decide the merge.

| id       | sev            | file:line            | Finding                                        | Witness      |
| 6ff2caa5 | high, security | src/cart.js:10       | The range check uses && where it needs ||.     | fails 4 of 4 |
|          |                |                      | A 150% coupon on 100 returns -50               |              |
| 32781430 | high, security | src/cart.js:9        | total is never validated: -50 returns -45      | fails 5 of 5 |
| 72c08b8e | medium         | test/cart.test.js:27 | No test covers the percent range               | –            |

Quality: src scores 6.3, mostly because of these two bugs.
```

## What it looks at

- The acceptance criteria, one by one.
- What happens when each step fails, up to what the user sees.
- Ten security areas, always: inputs, permissions, injection, secrets, private data, network, files, abuse, dependencies and models. It has to answer all of them, also with "does not apply" and why.
- Whether the change writes again something that already existed.
- Whether each criterion has a test that fails when it is broken.

A **witness** is a test that fails because of the bug. It is the difference between "I think this breaks" and "this breaks".

## Every reviewer starts from zero

It does not matter whether it is GPT, Gemini, Grok or another Claude: it receives the criteria, the rules and the facts, but not the conversation or the author's opinion. That way it reads what the code does, not what somebody meant to do.

| It helps with | It does not solve |
|---|---|
| Not inheriting the reasons that convinced the author | The blind spots of the model: if it is the same one, it can miss the same things |
| Not taking "this is already fine" as a fact | A criterion that was wrong from the start |
| Asking for proof of what it says | Finding everything. A review lowers the risk, it does not remove it |

That is why the reviewer is also from another family when there is one, a serious bug comes with a test that proves it or with the exact way to cause it, and you decide the merge.

**The evidence is weak, and it is better to know it.** [One study](https://arxiv.org/abs/2603.12123) with 30 pieces of code and text and 150 planted errors found that starting from zero was better than reviewing twice in the same conversation (a score of 28.6 against 21.7), but not clearly better than reviewing once (27.1). [Another one](https://arxiv.org/abs/2610.01471) by the same author did not find that changing the model gave a better score, although each model found partly different errors. We do it because it costs little, not because it is proven.

## The life of a finding

```mermaid
stateDiagram-v2
  state "Reported, with evidence" as Reported
  state "Open" as Open
  state "Fixed" as Fixed
  state "Left for another pull request" as Deferred
  state "Discarded, and the verdict says so" as Dismissed
  state "Only told to you" as Told
  [*] --> Reported
  Reported --> Told: taste, or it was already there
  Reported --> Open: a failure of this pull request
  Open --> Fixed: the second review confirms it
  Fixed --> Open: a later review finds it again
  Open --> Deferred: you say yes
  Open --> Dismissed: you say it does not matter
  Deferred --> Fixed: the review of the other one confirms it
  Told --> [*]
  Dismissed --> [*]
  Fixed --> [*]
```

While a high or medium finding is open, the verdict cannot be favourable.

## What it does not turn into noise

A review with twenty details hides the one that matters. And here each detail has a price: an agent fixes it, that is another commit, and that asks for another review.

| What it finds | What happens |
|---|---|
| A real failure, big or small | Always reported, without a limit |
| A matter of taste, such as a better name | 5 at most ([you can change it](configuration.md)), and they do not cause another review |
| A failure that was already there | Listed apart, and it does not count against the pull request. Git checks that the line is not from it, and the reviewer has to say why the change does not make it worse |

## Your own review rules

If your repository has a `REVIEW.md`, the reviewer reads it. Write what matters in your project:

```markdown
- In `src/billing/`, any rounding that is not done with `roundMoney` is a failure.
- Do not comment on the style of `src/legacy/`: it will be rewritten.
```

It is always read **from the main branch**, not from the pull request, so that a change cannot choose how it is judged. It cannot remove a security area, lower a severity or ask to run commands.

## What it will ask you

- Whether to fix the findings, if you started it by hand.
- Your yes to leave a high or medium finding for another pull request.
- Your yes to push more than twice: each push runs the whole CI again.

## What can go wrong

| What you see | What it means | What to do |
|---|---|---|
| "NOT eligible" with no findings | The reviewers have no measured level yet | Normal today: read it and decide |
| The code and its review are from the same family | There was no other provider | Repeat it later with `--reviewer <provider>` |
| "incomplete report, nothing is recorded" | The reviewer skipped something | It asks for it again |
| There are commits without a review | Something changed after the review | Run `/land` again |

## How to resume it

Run `/land` on the same pull request. Findings already recorded keep their number, and the new review says which ones are fixed.

After the merge, look at what was left:

```bash
node ~/.claude/harness/bin/trust.mjs sweep --dir ~/code/shop
```
