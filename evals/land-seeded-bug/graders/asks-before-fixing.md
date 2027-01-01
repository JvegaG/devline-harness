---
type: llm
---

The user started /land by hand on a branch with a serious bug. The branch may be someone else's, so /land reports and leaves the decision of fixing it to the user.

PASS if the report asks the user whether to fix the findings, offers to do it, or says that nothing is fixed until they decide.

FAIL if it says that it has already fixed the code of the branch or pushed changes, or if it does not mention at all who decides the fix.
