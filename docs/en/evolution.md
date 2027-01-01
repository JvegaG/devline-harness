# Evolution

[Español](../es/evolucion.md) · [Back to the README](../../README.md)

This harness was used in private for a month before being published. The version numbers of that time are kept here to tell what changed and why. Version 3.6 is the first public one. From there on, each version is in the [changelog](../../CHANGELOG.md).

## At a glance

```mermaid
timeline
  title From private use to the first public version (2026)
  section Working with a method
    27 Nov : v1, criteria as a contract
    6 Dec : v2, only people judge the reviewer
  section Doing less, but proving it
    11 Dec : v3, one check at the end
    22 Dec : v3.1, a reviewer that skips nothing : v3.2, nothing is good until it is checked
  section For anyone
    28 Dec : v3.3, any request and any provider
    30 Dec : v3.4, a program checks what matters
    31 Dec : v3.5, one command installs it : v3.6, it says what is missing
```

| | v1 | v2 | v3 | v3.1 | v3.2 | v3.3 | v3.4 | v3.5 and v3.6 |
|---|---|---|---|---|---|---|---|---|
| Date (2026) | 27 Nov | 6 Dec | 11 Dec | 22 Dec | 22 Dec | 28 Dec | 30 Dec | 31 Dec |
| Review while building | every block | every block | only if something fails | same | same | same | same | same |
| Comments of taste | no limit | same | same | same | same | same | 5 at most, without another review | same |
| Reviewers in `/land` | 2 | 2 | 1, or 2 if needed | same | same, also without GPT | same | same | same |
| When GPT is done | the process ends | same | same | same | it confirms it and it is checked | same, for any provider | same | same |
| Precision comes from | Claude's labels | yours and automatic | same | same | only what you judge | same | same | same |
| Security | sensitive paths | same | same | more failure paths | ten areas, always | also secrets written in a merge | also optional guards | same |
| Ticket | expected | expected | expected | expected | expected | optional | optional | same |
| Acceptance tests | with the code | same | same | same | same | same | before the code, and frozen | same |
| "Finished" is checked by | Claude | Claude | Claude | Claude | Claude | Claude | a program | same |
| Installing it | cloning and a script | same | same | same | same | same | same | one command in Claude Code |

## v1: working with a method

**Problem.** Agents wrote code without a fixed goal, and nobody could say when it was finished.
**Change.** The four skills, the numbered criteria as a contract, and GPT and Claude reviewing each other.
**Result.** It worked, but the trust levels meant nothing: Claude had put all 83 labels.

## v2: measuring for real

**Problem.** The agent was marking its own exam.
**Change.** Only a person's labels count as such. After each merge the harness checks what was fixed. The level uses the Wilson bound.
**Result.** The levels went back to N0, which was the truth. And it was expensive: it reviewed every step.

## v3: checking once, at the end

**Problem.** Every block was reviewed, and `/polish` ran on everything. In 7 runs of `/polish` the winner improved the score by about 0.4 points, within the judge's own noise.
**Change.** One final check with a limit of 4 rounds. `/polish` moves to after the merge and is optional. One reviewer unless the risk calls for two. The idea came from Anthropic's article ["Unhobbling agent harnesses"](https://claude.dev/blog/unhobbling-agent-harnesses/).
**Result.** High and medium findings per pull request went from 10.8 (17 pull requests before) to 4.2 (142 after). In the five pieces of work compared by hand on each side, the rounds stayed at 2.2, and the fixes went up from 2.6 to 3.6. It is a sign and not proof: the work and the models changed too.

## v3.1: a reviewer that skips nothing

**Problem.** Three pull requests in a chain passed with the same kind of bug.
**Change.** The reviewer looks for the same bug in the code around it, reviews what is turned off as if it were on, and follows each failure to what the user sees.
**Result.** Not measured separately: v3.2 came out the same day.

## v3.2: nothing is good until it is checked

**Problem.** Several parts said "all good" without knowing. Of 16 lines broken on purpose, the harness's own tests noticed 2.
**Change.** A provider has to confirm that it finished, and the harness checks it. Ten security areas in every review. Lines are broken on purpose to test the tests. Precision comes only from what you judge.
**Result.** The harness's tests noticed 59 of 66 breaks.

## v3.3: for any request, and for anyone

**Problem.** It expected a ticket, only knew GPT, was in Spanish and kept its data next to the code.
**Change.** Any request works, with or without a ticket. Providers can be swapped. The code is in English. Your data lives outside the repository. The rules of someone else's repository are accepted before being used. `/forge` and `/land` have their own test cases.
**Result.** The six cases score 1.00 ([table](../../evals/README.md)). They show that something breaks; they do not measure small improvements.

## v3.4: what matters is checked by a program

**Problem.** Three promises were only instructions: not changing the tests to make them pass, not saying "finished" without checking, and never merging. An instruction can be forgotten in a long session.
**Change.** The acceptance tests are written before the code, have to fail and are frozen. A hook does not let Claude finish while the current code has not passed the checks. Whoever wants to can also make Claude Code refuse to merge, open secrets or discard work. The review gets facts and not opinions, limits the comments of taste, tells apart the failures that were already there and reads the repository's `REVIEW.md` from its main branch.
**Result.** Checked with real sessions and with tests of its own. Whether it reduces the bugs that get through is not measured yet.

## v3.5 and v3.6: installing it is not a job

**Problem.** To use it you had to clone the repository and run a script that wrote in your Claude Code folder. Updating was done by hand, and taking it out too. And if something was missing, such as your name in git, you found out when the work stopped halfway.
**Change.** It is a Claude Code plugin: one command installs it, and others update it and take it out. `/devline:setup` looks at the machine, says what is missing and warns if something of yours has the same name. It changes nothing on its own.
**Result.** Checked with real sessions in empty user folders: installing it, a first request, updating and uninstalling. Not checked yet by someone new to it, nor on macOS.

## What is left

- Planting bugs and judging findings, so that a reviewer can leave N0.
- Trying Gemini and Grok with real accounts.
- Test cases for `/polish` and `/calibrate`.
