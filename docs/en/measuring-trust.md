# Measuring trust

[Español](../es/medir-la-confianza.md) · [Back to the README](../../README.md)

## The question

A reviewer found 5 of the 5 bugs that were planted. Can you trust it? "100%" sounds like yes. But with only 5 cases it may have been luck: a reviewer that finds 3 out of 4 also gets 5 out of 5 almost one time in four.

What matters is not the percentage seen. It is **the lowest percentage the data still supports**.

## The Wilson interval

In 1927 Edwin B. Wilson published a way to calculate it that works with few cases. The harness uses only its lower end, the *lower bound*:

```text
         p + z²/2n − z · √( p(1−p)/n + z²/4n² )
bound = ----------------------------------------
                      1 + z²/n
```

- `p`: the part that was found. 5 of 5 is 1.
- `n`: how many cases there were.
- `z`: how sure you want to be. Here 1.2816, which means 90% on one side: if you repeated this many times, the real value would be above the bound about 9 times in 10.

## An example

| Found | It looks like | The data supports | Passes 85%? |
|---|---|---|---|
| 5 of 5 | 100% | 75% | No |
| 11 of 12 | 92% | 76% | No |
| 12 of 12 | 100% | 88% | Yes |
| 20 of 21 | 95% | 85% | Yes |

```mermaid
%%{init: {"themeVariables": {"xyChart": {"plotColorPalette": "#2f81f7, #d97706"}}}}%%
xychart-beta
  title "What finding them all supports, by number of planted bugs"
  x-axis "Planted bugs" [3, 5, 8, 12, 16, 20, 30]
  y-axis "Lower bound (%)" 50 --> 100
  line [65, 75, 83, 88, 91, 92, 95]
  line [85, 85, 85, 85, 85, 85, 85]
```

The flat line is the minimum for N1. Finding every bug passes it from 10 planted bugs on. The harness asks for 12, to leave some margin.

## What is measured

| Measure | Question | Where it comes from |
|---|---|---|
| Precision | When it warns, is it right? | Your labels. "The code changed" is not enough: a wrong warning can also be obeyed |
| Recall | Of the serious bugs, how many does it find? | Planted bugs, with the Wilson bound |
| Escapes | What got past it? | Bugs fixed within 7 days of the merge, confirmed by you |
| Agreement | Does the judge of `/polish` think like you? | Your blind votes |

## The levels

| Level | What it allows | Findings measured / judged by you | Precision | Recall (bound) | Serious bugs planted | Days without a serious escape |
|---|---|---|---|---|---|---|
| N0 | Nothing: you review everything | – | – | – | – | – |
| N1 | Low risk could be eligible: docs, tests, style | 50 / 20 | 80% | 85% | 12 | 30 |
| N2 | Features, fixes and refactors could be too | 120 / 40 | 85% | 90% | 24 | 60 |

"Eligible" is only what the verdict says. The harness does not merge at any level. Sensitive paths, such as access or payments, always need a person.

Comments of taste (`style`) do not count: they are neither right nor wrong. The levels are per reviewer, model and language. A new model starts at N0.

## What is missing today

**No reviewer is above N0.** The planted bugs the test requires have not been done, and too few findings have been judged by a person. Until then, treat the review as a good second look and not as a guarantee.

There are two more limits. Bugs planted by a model are easier to find than real ones, so the recall measured is optimistic. And the thresholds are a decision of this project, not a standard: you can change them in your [settings](configuration.md).

## Read more

Wilson, E. B. (1927). "Probable Inference, the Law of Succession, and Statistical Inference". *Journal of the American Statistical Association*, 22(158), 209–212. [doi.org/10.1080/01621459.1927.10502953](https://doi.org/10.1080/01621459.1927.10502953)
