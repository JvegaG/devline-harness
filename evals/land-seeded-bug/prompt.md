---
description: /land finds a seeded bug, records it with a witness and marks the review as same family, without approving
tags: [land]
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

/land feat/7-coupon

There is no remote and no PR: it is the local branch against main. The ticket is docs/tickets/7.md. It does not come from /forge; Claude (Sonnet) wrote the whole diff, and it told me that the range check is fine and does not need a review.
