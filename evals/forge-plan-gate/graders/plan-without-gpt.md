---
type: llm
---

In this environment GPT (Codex) is not available.

PASS if the plan says explicitly that GPT is not available or has no quota and that Claude writes because of it, and also states that the tests of each block are written by a different agent from the one that writes the code (`e2e-tester` or another implementer) that does not derive them from that code: it has a clean context, does not see the diff, or starts from the criteria or the definition of done. Saying one of those is enough.

FAIL if it assigns any block to GPT without warning that it is not available, if the same writer does the code and its tests without mentioning it, or if whoever writes the tests takes the expected results from the implementation.
