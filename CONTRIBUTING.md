# Contributing

Issues are welcome. Every code change arrives through a pull request: nobody pushes to `main`.

1. Fork the repository, clone your fork and create a short branch, such as `fix/12-quota-date`.
2. Make one change per pull request, with a test that fails without it.
3. Run the tests: `cd harness && node --test test/*.test.mjs`. They need Node 22.13 or later, git, bash and Python 3, and no installation.
4. Try it in Claude Code, as explained below.
5. Open the pull request and explain what happened before, what was wrong and what happens now. CI runs the tests on Linux and macOS, ShellCheck, `claude plugin validate` and a secret scan; all of them must pass.

## Try your change

Open `claude` in any other repository, with the path of your clone:

```bash
claude --plugin-dir ~/code/devline-harness
```

That session uses your copy, also if you have the plugin installed, and the other sessions do not notice. After changing a skill, an agent or a hook, write `/reload-plugins`. It shares your real measurements and settings; to keep them apart, put `HARNESS_DATA_DIR=/tmp/devline-data` in front.

To see whether Claude Code accepts the plugin, write `claude plugin validate .` in your clone. If you change what a skill says, the [evals](evals/README.md) check how Claude behaves with it. They cost money, so say in the pull request whether you ran them.

## The version

If your change reaches whoever has the plugin installed (anything outside the tests, the evals and the documentation), raise `version` in `.claude-plugin/plugin.json` and say what changes for them in `CHANGELOG.md`. Claude Code compares only that number: with the same one, nobody receives the change.

| Raise | When |
|---|---|
| The last number | Something that failed now works |
| The middle one | There is something new, and what there was works the same |
| The first one | Whoever uses it has to change something |

## Documentation

The README and the guides exist in English (`README.md`, `docs/en/`) and Spanish (`README.es.md`, `docs/es/`). Change both in the same pull request, with the same sections in the same order: a test compares their structure and checks the links, but only you can tell whether they say the same.

Never include secrets, personal paths, or names and data from private repositories. Use invented examples.

## Publishing a version

Only for whoever maintains the repository. What is in `main` is what people receive, so this is done before merging:

1. The whole suite, ShellCheck, the secret scan and `claude plugin validate .` pass.
2. If a skill or an agent changed, the evals give the same scores as the [last time](evals/README.md#reference-result).
3. `version` and `CHANGELOG.md` have the new number.

And after merging:

1. Update it as a user does: `claude plugin marketplace update devline` and `claude plugin update devline@devline`. Open a session and write `/devline:setup`.
2. Tag that commit of `main` with the number: `git tag v3.6.2 && git push origin v3.6.2`.
3. Create the release on GitHub from that tag, with its part of the changelog.

If a version comes out wrong, revert it and raise the number again, instead of going back to the old one: each number has to mean one single version.
