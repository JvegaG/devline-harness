# Changelog

What changes for whoever uses the plugin, newest first. The number is the `version` in `.claude-plugin/plugin.json`. How the harness got here, and why, is in [Evolution](docs/en/evolution.md).

## 3.6.2 (1 January 2027)

First public version.

### Fixed

- `/forge --resume` also says what was asked of each unfinished block. Before, that was lost when Claude was the one writing it.
- `/land` launched by `/polish` goes on without asking, as with `/forge`.

## 3.6.1 (1 January 2027)

### Fixed

- `/land` started by hand asks before fixing anything, because the branch may be someone else's. Started by `/forge`, it works as before.
- The guide to add your own provider has an example that works. Following the previous one stopped every command.

## 3.6.0 (31 December 2026)

### Added

- `/devline:setup` looks at your machine, says what is missing and how to fix it, and changes nothing. It warns you if a skill or command of your own has the same name as one of the harness's.
- `devline setup --guards` and `--remove-guards`: the optional guards no longer need a clone of the repository.

### Fixed

- A settings or policy file that is not valid JSON is named without showing a piece of it, because it could be a key.

## 3.5.0 (31 December 2026)

### Added

- The harness is a Claude Code plugin: one command installs it, and it can be updated, turned off and uninstalled from Claude Code.
- The `devline` command, which the skills use and you can write with `!` in front.

### Changed

- `install.sh` no longer installs. It is only for whoever used the harness before, with `--uninstall`: [how to move to the plugin](docs/en/migrating.md).
