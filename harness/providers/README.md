# Providers

One file per provider. The harness loads the ones in this folder and those the user puts in `~/.local/share/devline-harness/providers/`; a user's file with the same `id` does not replace the one here: it is rejected.

| Field | What it is |
|---|---|
| `id` | Name of the family, in lowercase: `gpt`. It names its reviewer (`reviewer-gpt`). |
| `name`, `tool` | What it is called in messages and which program runs it. |
| `rank` | Default order: the lowest writes first. The user changes it with `providers.order`. |
| `modelPattern` | Expression that recognises its models, with the version. |
| `models` | Model for `write`, `review` and `read`. `<ID>_MODEL` overrides it. |
| `readOnly` | `true` only if the program guarantees that it cannot write while reviewing. With `false`, it reviews in a disposable copy and we check that it changed nothing, in the original either (including ignored files, configuration and hooks). It is a check, not a cage: the program runs with your permissions. In a partial clone (`--filter`), the copy only sees what the original already downloaded. |
| `installed()` | Is the program on this machine? Without network and without spending quota. |
| `install` | What to do to install it. |
| `command({ mode, model, effort, requestFile, dir })` | `{ cmd, args, stdin?, env? }`. `stdin` is the path of a file. The order always goes in a file, because a long one does not fit as an argument. |
| `quotaError` | Expression that recognises the line it prints when it is out of quota. |
| `repoConfig` | Optional. Expression with other paths of the repo that the program loads on its own. The copy it reviews in already lacks those of the known agents (`.agents`, `.claude`, `.codex`, `.cursor`, `.gemini`, `.grok`, `.mcp.json` and `.env*` except its examples), because anyone could have written them. The repo's instructions (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) stay: they are reviewed like the rest of the change. |
| `quotaExitsWithZero` | `true` if it says it is out of quota and still exits with 0. Without this, `quotaError` is only checked when the program fails: work that goes well can mention quotas. |
| `judge` | Name its votes as a judge are saved under, if it is not the `id`: Claude's are `judge-opus`. |
| `experimental` | `true` until someone has tried it with a real account. It is not used until the user adds it to `providers.order`, and it is marked when it reviews. |

## Adding another one

1. Save this in `~/.local/share/devline-harness/providers/mycli.mjs`, with your own `id` and program. It needs nothing else. Do not copy the files of this folder there: they load others that are only here, and a provider that does not load stops every command.

   ```js
   import { spawnSync } from 'node:child_process';

   export default {
     id: 'mycli',
     name: 'My CLI',
     tool: 'My CLI',
     rank: 9,
     experimental: true,
     modelPattern: /^mymodel-\d[\w.-]*$/,
     models: { write: 'mymodel-1', review: 'mymodel-1', read: 'mymodel-1' },
     readOnly: false,
     install: 'https://example.com/install',
     installed: () => spawnSync('mycli', ['--version']).status === 0,
     // The order arrives through standard input. If your program only takes an argument, look at grok.mjs.
     command: ({ model, requestFile }) => ({ cmd: 'mycli', args: ['--model', model], stdin: requestFile }),
     quotaError: /^.*(?:rate limit exceeded|quota exceeded).*$/im,
   };
   ```

2. Fill in the fields from its official documentation and leave the link in the comment. What is not documented is not assumed: `readOnly: false` and `experimental: true`.
3. Add it to `providers.order` in your `policy.json` and check that it appears in `! devline trust quota`, written in `claude`. Then give it something small in a test repo: `! devline agent <id> trial <folder> write low <order.md>`. It has to exit with 0 and leave its report.
4. Repeat with `review` and, if you can, with the quota used up: the exact line of the message is what changes most from one program to another.
5. To bring it to this repository, put it in this folder and add its case to `harness/test/providers.test.mjs` with a fake program, like those of Gemini and Grok.

## Experimental

Gemini and Grok are written from their documentation and tested with fake programs, not with a real account. They are off even if you have them installed: turn them on with `"providers": { "order": ["gemini"] }` in `~/.local/share/devline-harness/policy.json`. Gemini does not write in a folder you do not trust: open it there first and accept it. If you use them, tell us how it went with the "Provider report" issue template.
