# /forge: make it work

[Español](../es/forge.md) · [Back to the README](../../README.md)

## What it is for

It turns a request into a pull request that meets criteria you approved.

```mermaid
flowchart TD
  A["Request or ticket"] --> B["Reads the repo:<br/>rules, code, gates"]
  B --> C["Plan with numbered criteria"]
  C --> D{"You approve"}
  D -- "change it" --> C
  D -- yes --> E["Blocks of code"]
  D -- yes --> F["Tests, written by<br/>someone else"]
  E --> G["Final check:<br/>gates, criteria, broken lines"]
  F --> G
  G -- "something fails" --> H["A specific fix<br/>round N of 4"]
  H --> G
  G -- "4 rounds used" --> I["It stops and tells you why"]
  G -- "all green" --> J["Pull request and /land"]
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

## What it will ask you

- To approve the plan. Nothing is written or run before that. With a ticket, its card can move to "In progress" first.
- To accept the rules the repository brings, if there are any.
- Permission to install dependencies or start services.
- A decision, if the 4 rounds run out or two rules contradict each other.

It does not ask for a ticket. If your repository requires one, the plan says so and offers to create it.

## What can go wrong

| What you see | What it means | What to do |
|---|---|---|
| It says it has used its 4 of 4 rounds | It is stuck. It says which criterion fails, why, and what it proposes | Approve the proposal or change the criterion |
| "OUT OF QUOTA" | A provider ran out | Nothing: another one continues |
| "Over the ceiling (800/30)" | More than 800 real lines or 30 files | Accept splitting it into several pull requests |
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

It says what is done, what its author confirmed in the meantime and what is missing. It does not plan again.
