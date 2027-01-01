# Security policy

## Reporting a vulnerability

Report it in private from the repository's **Security → Report a vulnerability** page. Do not open a public issue. Include the steps to reproduce it and what an attacker would gain.

Only the latest version receives fixes.

## What this project runs on your machine

- Claude Code and the agent CLIs you have installed, with your own accounts and permissions.
- The checks of the repository you point it at (tests, linters, builds). Running a repository's tests runs its code: do it only with repositories you trust, or inside a container or virtual machine.
- Two hooks of the plugin, in every session of Claude Code. They only act while the harness is working in that repository, and they use no network.
- `git` and `gh`, with your session. The harness never approves or merges a pull request.

## Repositories you did not write

A repository can include a `.harness.json` file with commands and rules. Nothing in it is used until you see all its rules and accept them, and you are asked again whenever one changes. The only exception is a rule that asks for more human review. Even an accepted file cannot remove a human review that your own profile requires.

## Your data

Measurements, lessons, profiles and accepted commands stay in `~/.local/share/devline-harness/`, outside this repository. The harness sends no telemetry. The agents you use do send code and prompts to their providers.
