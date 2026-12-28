# Contributing

Issues are welcome. Every code change arrives through a pull request: nobody pushes to `main`.

1. Fork the repository and create a short branch, such as `fix/12-quota-date`.
2. Make one change per pull request, with a test that fails without it.
3. Run the tests: `cd harness && node --test test/*.test.mjs`. They need Node 22.13 or later, git, bash and Python 3, and no installation.
4. Open the pull request and explain what happened before, what was wrong and what happens now. CI runs the tests on Linux and macOS, ShellCheck and a secret scan; all of them must pass.

Never include secrets, personal paths, or names and data from private repositories. Use invented examples.
