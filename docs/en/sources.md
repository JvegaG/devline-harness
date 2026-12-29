# Sources

[Español](../es/fuentes.md) · [Back to the README](../../README.md)

What we read, what we took and what we do differently. Every page was read again in December 2026 to check what is said here. Figures a company gives about itself are its own and nobody else has confirmed them.

## The three that changed the most

### Unhobbling agent harnesses

Lance Martin, 2026. [claude.dev](https://claude.dev/blog/unhobbling-agent-harnesses/)

- **It says:** structure added to help older models becomes a burden for new ones. In its test, a reviewer checking every tool call raised the cost by about 89% without being more accurate, mandatory delegation by 55%, verification rituals by 23% and "be extra careful" by 11%.
- **We took:** version 3. One check on finished work, specific failures sent back, and a limit on retries.
- **Differently:** its test is a support desk, not code. We keep a review of every pull request, and mandatory tests by another author.

### Rethinking Claude Code best practices

Lydia Hallie, 2026. [claude.dev](https://claude.dev/blog/rethinking-claude-code-best-practices/)

- **It says:** what matters has moved from how you write the prompt to how you set up permissions, isolation and automatic checks. Remove instructions in capitals, write the acceptance tests first and protect the checks.
- **We took:** rules with their reason instead of capitals, the acceptance tests written first and frozen, a hook that does not let Claude finish unchecked work, and optional rules against what cannot be undone.
- **Differently:** their hook runs all the checks each time Claude stops; ours only looks at whether the current code already passed them, so it is immediate. We do not use cloud sessions, because this has to work on anyone's machine.

### How the Claude Code team does code review

Addy Osmani, Morgan Westlee Lunt and Qing Wang, 2026. [claude.dev](https://claude.dev/blog/solving-code-review-at-anthropic)

- **It says:** the reviewer looks at the change with a fresh context, a second group votes on each finding, and comments of style are dropped. Failures that were already there are marked as such. A `REVIEW.md` says what matters. In their own figures, between June and September they merged more than twice as many pull requests, and the part that was reverted fell by more than 40%.
- **We took:** a limit for comments of taste, a separate list for what was already there, and `REVIEW.md`.
- **Differently:** they let low-risk changes through without a person; we do not, because our reviewers have no measured level yet. We do not vote on each finding either: a second group costs more than one person's project can pay, so we ask for a test that proves the bug.

## From Anthropic

| Source | What it says | What we do with it |
|---|---|---|
| [Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps), 2026 | A planner, a generator and a separate evaluator. Agents are too kind to their own work. In one example it cost 200 USD against 9 for a single agent | Writer and reviewer are always different. The evaluator only comes in at the end because of that cost |
| [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents), 2025 | A list of features in JSON, because the model overwrites it less than Markdown. Testing in a browser helps a lot | The state is saved in JSON, and web projects are checked in a browser |
| [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system), 2025 | Several agents use about 15 times more tokens than a chat. Each one needs a goal, a format, tools and boundaries | Few agents, with coherent blocks and complete orders |
| [Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents), 2026 | Start with 20–50 tasks from real failures, and compare model judges with people | Test cases for `/forge` and `/land`. We only have 6 |
| [Measuring AI agent autonomy in practice](https://www.anthropic.com/research/measuring-agent-autonomy), 2026 | With experience, people approve more automatically and also interrupt more. Approving every action adds friction without clear safety | You approve the plan and the merge, not each step |
| [Trustworthy agents in practice](https://www.anthropic.com/research/trustworthy-agents), 2026 | Planning first moves supervision from the step to the strategy | The plan is the first gate |
| [Building effective agents](https://www.anthropic.com/research/building-effective-agents), 2024 | Start with the simplest thing and add complexity only when needed | Each version also removes parts |

## From other teams

| Source | What it says | What we do with it |
|---|---|---|
| [Harness engineering](https://openai.com/index/harness-engineering/), OpenAI, 2026 | About 1,500 pull requests without handwritten code. The error messages of their checks tell the agent how to fix the problem. Their light merge gates "would be irresponsible" with little volume | Our messages say what to do next. We have little volume, so the merge gate is strict |
| [All code is slop (except mine)](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine), Lauren Tan, 2026 | Each correction to an agent becomes an automatic check. About 0.5% of their changes are reverted | Repeated corrections go to the "lessons" of the repo. Turning them into checks is still by hand |
| [Harness engineering: first thoughts](https://www.martinfowler.com/articles/exploring-gen-ai/harness-engineering-memo.html), Birgitta Böckeler, 2026 | A harness mixes fixed rules and agents. OpenAI's article says little about checking what the program does | Acceptance checks behaviour, not only code quality |
| [AI is approving our pull requests](https://intercom.com/blog/ai-is-approving-our-pull-requests-heres-how-we-made-it-safe), Intercom, 2026 | Over 19% of their changes are approved without a person, after a controlled pilot, and never the large ones | A size limit. We do not approve any |
| [When should AI be allowed to approve a pull request?](https://rootly.com/blog/when-should-ai-be-allowed-to-approve-a-pull-request), Rootly, 2026 | A proposal, not tried yet: only low risk, the highest score and no sensitive paths. The author cannot approve | The same conditions are in our levels, and they only inform |
| [LLM judge calibration](https://mlflow.org/articles/llm-judge-calibration/), MLflow, 2026 | Measure first how much people agree with each other, and use Cohen's kappa | We compare the judge with you, with a plain percentage instead of kappa |
| [Lessons from building static analysis tools](https://research.google/pubs/lessons-from-building-static-analysis-tools-at-google/), Google, 2018 | A warning nobody acts on is an "effective false positive". Checks in code review must stay below 10% | We measure what was addressed, but precision comes from your labels |
| [State of mutation testing](https://research.google/pubs/state-of-mutation-testing-at-google/), Google, 2018 | Break only lines of the change, one break per line at most, and show it during the review | `bite.mjs` does the same with up to 8 breaks |
| [Software factories, light and dark](https://addyosmani.com/blog/software-factories/) and [Human judgment relocates](https://www.oreilly.com/radar/human-judgment-doesnt-leave-the-software-factory-it-relocates/), Addy Osmani, 2026 | A factory is many loops with a harness, fed by a queue of work. Human judgment moves to other places | We are a "light" one: a loop and a gate, without a queue |

## Studies

| Study | What it found | What we do with it |
|---|---|---|
| [Judging LLM-as-a-Judge](https://arxiv.org/abs/2306.05685), 2023 | Judges prefer a position and longer answers. Asking twice with the order swapped helps. It could not tell whether they prefer their own answers | The judge of `/polish` compares in both orders |
| [LLM evaluators recognize and favor their own generations](https://arxiv.org/abs/2404.13076), 2024 | The better a model recognises its own text, the more it prefers it | The reviewer comes from another family |
| [Who judges matters](https://arxiv.org/abs/2609.17857), 2026 | Judges prefer answers from their own family by 3 to 8 points. It is not about code | The same, and the verdict says when it could not be done |
| [Cross-Context Review](https://arxiv.org/abs/2603.12123), 2026 | Reviewing from zero was better than reviewing twice in the same conversation, but not clearly better than once. Small, 30 pieces, and by a single author | Every reviewer starts from zero, and [we say what that does not solve](land.md#every-reviewer-starts-from-zero) |
| [When does a second model help?](https://arxiv.org/abs/2610.01471), 2026 | A strong model from another company did not score clearly better, but it found partly different errors. By the same author, also with 30 pieces | Another family when there is one, without promising that it is better |
| [Comparing developer and LLM biases in code evaluation](https://arxiv.org/abs/2603.24586), 2026 | The best model judges do 12–23% worse than people | A judge counts only when it agrees with you |
| [Human-in-the-loop patch evaluation](https://arxiv.org/abs/2511.10865), 2025 | A shared rubric brings the judge closer to people: kappa 0.75 where the people agreed with each other, 0.57 in all cases | One rubric for the judge, the reviewer and you |
| [BitsAI-CR](https://arxiv.org/abs/2501.15134), 2025 | At ByteDance, a second step that filters warnings reaches 75% precision | Serious findings need evidence and a witness |
| [Does AI code review lead to code changes?](https://arxiv.org/abs/2508.18771), 2025 | Depending on the tool, between 1% and 19% of its comments led to changes, against 60% for people | Fewer findings and better proven |
| [Human-AI synergy in agentic code review](https://arxiv.org/abs/2603.15911), 2026 | Suggestions from agents are adopted less than those from people, and over half of the rejected ones were wrong or solved another way | A person decides |
| [CodeReviewBench](https://arxiv.org/abs/2611.26942), 2026 | A comment is useful if the developer acts on it | We use it as a sign, not as precision: here the harness itself asks for the fixes |
| [SWE-PRBench](https://arxiv.org/abs/2603.26130), 2026 | Models find 15–31% of what people pointed out, and get worse with more context | Short orders, and we measure what gets through |
| [CR-Bench](https://arxiv.org/abs/2603.11078), 2026 | Looking for every bug brings a lot of noise | Low findings do not block |
| [SWE-Mutation](https://arxiv.org/abs/2605.22175), 2026 | Tests written by models miss many of the planted bugs | Lines are broken to check the tests |
| [WitnessGym](https://arxiv.org/abs/2609.36635), 2026 | Writing a test that shows a bug is still hard for agents | A witness is always run before it counts |
| [Wilson](https://doi.org/10.1080/01621459.1927.10502953), 1927 | How to estimate a proportion with few cases | The level of each reviewer ([explained](measuring-trust.md)) |

## Documentation of the programs

- Claude Code: [code.claude.com/docs](https://code.claude.com/docs)
- Gemini CLI, without interaction: [geminicli.com](https://geminicli.com/docs/cli/headless/)
- Grok Build, without interaction: [docs.grok.com](https://docs.grok.com/build/cli/headless-scripting)
