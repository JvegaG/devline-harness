# Design principles

They hold for any language. The repo's instructions (AGENTS.md, CLAUDE.md, guides) win if they say otherwise.

**Reuse before creating.** Before writing a function, constant, type, component or query:
1. Search for it by name, by what it does and, if it is a constant, by its value. Look first in the module, then in the repo's shared folder and then in the dependencies already installed.
2. If it exists, use it. If it almost fits, extend it without breaking those who already use it. If it is in another module and now two need it, move it to the shared place.
3. Copying and changing a detail is not reusing: two copies end up behaving differently.
4. Each value with a meaning (limit, time, path, key) lives in a single place with a name.

**Design it to grow.**
- One unit, one reason to change. If explaining it takes an "and also", it is two.
- A new case is added without rewriting the earlier ones: data or a strategy instead of another branch in a long `if`.
- An implementation can be swapped for another with the same contract without its users noticing.
- Small contracts: nobody depends on methods they do not use.
- Logic does not know the database, the network or the interface: it receives them. Dependencies point inwards, as in the repo's architecture.
- It must keep working with much more volume: bounded and indexed queries, no call per item, a maximum time for anything external, and repeating an operation does not duplicate it.

**Without overdoing it.** Do not add layers, options or abstractions for a future nobody asked for. Extract when two places share the same reason to change, not because they look alike.

**Safe from the start.** Validate what comes from outside, check who is allowed to do it, do not build queries or commands by joining text, and do not write secrets or personal data in code, logs or tests.
