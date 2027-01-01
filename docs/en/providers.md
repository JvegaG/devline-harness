# Providers

[Español](../es/proveedores.md) · [Back to the README](../../README.md)

## Who does what

Claude plans, decides and talks to you. The other providers write and review if you have them. A **family** is all the models of one company: GPT is one, Claude is another.

| You have | Who writes | Who reviews |
|---|---|---|
| Only Claude | Sonnet | Opus. The verdict says it is the same family |
| Claude and one more | The other one, and Sonnet where a browser or services are needed | The family that did not write |
| Claude and two more | The same, in your order | The same. If a second reviewer is needed, it comes from the third family |

Models tend to prefer what they wrote themselves ([sources](sources.md)). That is why the reviewer comes from another family when possible. Whichever it is, [this is what it receives](land.md#every-reviewer-starts-from-zero).

## Add GPT

It works through Codex and its plugin for Claude Code. You need an account of ChatGPT or an API key of OpenAI. In `claude`, one at a time:

```text
/plugin marketplace add openai/codex-plugin-cc
/plugin install codex@openai-codex
/reload-plugins
/codex:setup
```

The last one says whether Codex is installed and logged in, and how to fix it. `/devline:setup` only sees whether the plugin is there, not whether you are logged in.

## Choose the order

Create `~/.local/share/devline-harness/policy.json` with only what you change:

```json
{ "providers": { "order": ["gpt"], "exclude": ["grok"] } }
```

`order` says who goes first. `exclude` says who is never used, even if installed. Check the result:

```text
! devline trust quota
```

## When one runs out of quota

The harness reads the notice, saves until when and gives the work to the next one. Whoever continues receives the original order, the files that were left and what is missing. When the time passes, the provider is used again. To try it earlier: `! devline trust quota --clear gpt`.

## Experimental ones

Gemini and Grok are written from their official documentation and tested with fake programs, not with a real account. They stay off until you add them to `order`:

```json
{ "providers": { "order": ["gemini"] } }
```

Google says that Gemini CLI was replaced by Antigravity CLI in June 2026. This adapter is for Gemini CLI; there is none for Antigravity yet.

If you try one, tell us how it went with the "Provider report" issue template.

## Reviewing without write access

Codex guarantees that it only reads. For the others, the harness makes a disposable copy of the repository, removes the configuration folders of the agents it knows (`.claude`, `.codex`, `.cursor`, `.gemini`, `.grok`, `.agents`, `.mcp.json`) and the real `.env` files, and checks afterwards that nothing changed. It is a check, not a cage: the program runs with your permissions, and it still reads `AGENTS.md`, `CLAUDE.md` or `GEMINI.md` from the code. Do not use it to review code from someone you do not trust.

## Add your own

One file in `~/.local/share/devline-harness/providers/` is enough. [The guide](../../harness/providers/README.md#adding-another-one) has an example to copy and every field.
