# /forge: make it work

[Español](../es/forge.md) · [Back to the README](../../README.md)

## What it is for

It turns a request into a pull request that meets criteria you approved.

```mermaid
stateDiagram-v2
  state "Plan with numbered criteria" as Plan
  state "Acceptance tests" as Tests
  state "Acceptance tests frozen" as Frozen {
    state "Writing code and unit tests" as Build
    state "Final check" as Check
    state "A specific fix" as Fix
    [*] --> Build
    Build --> Check
    Check --> Fix: something fails
    Fix --> Check: round 2, 3 or 4
  }
  state "Code and final check, without frozen tests" as Manual
  state "It stops and tells you why" as Stopped
  state "Pull request and /land" as PR
  [*] --> Plan
  Plan --> Plan: you ask for changes
  Plan --> Tests: you approve it
  Plan --> Manual: you approve it, and only a person can check it
  Tests --> Frozen: running them fails, as it should
  Frozen --> Tests: one is wrong and you say yes
  Frozen --> Stopped: 4 rounds used
  Frozen --> PR: everything passes
  Manual --> PR: everything passes, and it says what you have to check
  Manual --> Stopped: 4 rounds used
  Stopped --> Frozen: you decide how to go on
  Stopped --> Manual: the same, if there were no frozen tests
  PR --> [*]
```

## When to use it and when not

Use it for a feature, a fix or a refactor you would want reviewed. A change of one or two lines you can check at a glance is faster by asking Claude directly: here the plan and the review would cost more than the change.

## Example

```text
/forge I need the cart to accept percentage discount coupons
/forge #212
/forge https://github.com/ana/shop/issues/212 ~/code/shop
```

This is a real plan, shortened, for the first one:

```text
What already exists
- src/cart.js:1 has roundMoney and src/cart.js:5 has subtotal(items).
- AGENTS.md requires pure functions and no dependencies. Invalid input throws RangeError.

Acceptance criteria
1. applyCoupon(100, 15) returns 85.
2. A percent below 0, above 100, NaN, infinite or not a number throws RangeError.
3. The limits are valid: 0% leaves the total unchanged and 100% returns 0.
4. A total that is negative, not finite or not a number throws RangeError.
5. The result is rounded to 2 decimals: applyCoupon(19.99, 10) returns 17.99.

Work
| Block    | Files             | Writer                    |
| Function | src/cart.js       | Sonnet implementer        |
| Tests    | test/cart.test.js | another Sonnet implementer|

Do you approve this plan, or would you change anything?
```

## What a program checks, so that nobody has to remember it

An instruction can be forgotten in a long session. These three things do not depend on Claude remembering them:

| What | How | What it does not cover |
|---|---|---|
| The acceptance tests do not change to make the code pass | A hook stops any edit. `devline trust checks` also compares them with the commit you can see in the branch, because a shell command does not go through the hook | A test that was badly written from the start: read them, they are short. And what decides how they run, such as the script in `package.json` or the configuration of the test tool: only the files named are frozen, and the rest is seen in the review |
| "Finished" means checked | When Claude is about to stop, another hook looks at whether the current code passed the checks. If not, it goes back to work | After 3 times in a row it lets Claude stop and warns you, so that it does not go round in circles |
| A test that checks nothing | The acceptance tests have to fail before the code exists, or they are not accepted | A test that fails for the wrong reason. The final check breaks lines on purpose to find these |

If a frozen test is wrong, Claude tells you why and waits for your yes. The reason stays written in the pull request.

The second hook only acts in the session that is running that `/forge`. It also lets Claude stop while agents are working or while it waits for a decision of yours. If all that is left running is a command, such as a development server, it lets Claude stop too, but tells you that the work is not checked yet.

[What a program can prevent](limits.md) has the complete list, with what gets through.

## What it will ask you

- To approve the plan. Before that no code is written, and it only runs commands to look at your repository. With a ticket, its card can move to "In progress" first.
- To accept the rules the repository brings, if there are any.
- Permission to install dependencies or start services.
- A decision, if the 4 rounds run out or two rules contradict each other.
- Your yes to change an acceptance test that turned out to be wrong.

It does not ask for a ticket. If your repository requires one, the plan says so and offers to create it.

## What can go wrong

| What you see | What it means | What to do |
|---|---|---|
| It says it has used its 4 of 4 rounds | It is stuck. It says which criterion fails, why, and what it proposes | Approve the proposal or change the criterion |
| "OUT OF QUOTA" | A provider ran out | Nothing: another one continues |
| "Over the ceiling (800/30)" | More than 800 real lines or 30 files | Accept splitting it into several pull requests |
| "Work is NOT checked" | Claude tried to finish 3 times without the checks passing | Ask it what fails, or tell it to drop the work |
| A break nobody notices | The tests do not check that line | It adds a test or explains why it does not matter |

This is a real stop at the limit:

```text
What is blocking
- Criterion 2: src/cart.js:10 uses percent < 0 && percent > 100, which can never
  be true. It should be ||.
- Criterion 3: total is never validated.

Why it got stuck: all four rounds sent the same request to the same writer.
```

## How to resume it

If Claude's quota runs out or you close the session, the state is saved in the repository, in `.harness-out/`:

```text
/forge --resume forge-shop-212
```

`forge-shop-212` is the name of that work, the *run*. `/forge` chooses it from the repository and the ticket or the request. To find it, look at the file in `.harness-out/` and take away the first `forge-` and the `.json`: `forge-forge-shop-212.json` is the run `forge-shop-212`.

It says what is done, what its author confirmed in the meantime and what is missing. It does not plan again.
