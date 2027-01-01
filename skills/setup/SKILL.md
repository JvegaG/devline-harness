---
name: setup
description: Checks whether this machine has what the harness needs, says how to fix what is missing, and adds or takes out the optional guards. It changes nothing unless the user asks for it.
argument-hint: "[guards merge,secrets,discard | remove-guards]"
disable-model-invocation: true
allowed-tools: Bash(devline setup), Bash(devline setup --guards)
---

# /devline:setup: is this machine ready?

Always write to the user in the language they use.

## Without arguments: check
1. Run `devline setup`. It only reads.
2. Tell them in a few lines whether they can start, and for each `✗` or `⚠` what it means for them and the exact step that fixes it. A `·` is optional: mention it in one line, without presenting it as a problem.
3. If everything is ready, say so and finish with what to write next: `/forge <what you need>` in their repository.

If it says that Node is missing or too old, nothing else in the harness works until that is fixed: start there.

The `devline` command only exists inside Claude Code. When the user has to run one, give it as `! devline …`, to write here, and never for their own terminal. The others, such as `git config` or `gh auth login`, are for their terminal.

Tell only what the output says. If it does not mention clashes or earlier installations, neither do you.

## What you do not do on your own
- Installing programs, signing in to accounts or changing the git configuration: give the command, and run it only if the user asks.
- Renaming, moving or deleting skills, commands or hooks of the user, or editing their `settings.json`, to solve a clash. They may be in use. Say which one it is and what they can do.

## Guards: only if the user asks
They are permission rules that make Claude Code refuse some actions, in every session on this machine and not only with the harness.
- To explain them: `devline setup --guards`. It changes nothing.
- To add them: `devline setup --guards <groups>`, only with the groups the user named. If they did not say which, ask.
- To take them out: `devline setup --remove-guards`, only if the user asks for that. Never because a guard refused something you were doing: in that case stop and tell them.
