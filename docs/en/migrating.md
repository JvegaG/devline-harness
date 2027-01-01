# Moving from an installation before the plugin

[Español](../es/migrar.md) · [Back to the README](../../README.md)

**If this is your first installation, you do not need this.** Follow the [README](../../README.md#install).

This is for people who already used the harness when it was not a plugin yet. The old and the new one can be on the same machine, but then the short commands run the old one and each hook can run twice.

## Which one you have

```bash
ls -ld ~/.claude/harness ~/.claude/skills/forge
```

| The line starts with | What it is | Go to |
|---|---|---|
| `l`, and has an arrow `->` | Links that `install.sh` created | [Links](migrating.md#links-created-by-installsh) |
| `d` | Real folders | [Real folders](migrating.md#real-folders) |
| "No such file or directory" in both | There is nothing to move | [README](../../README.md#install) |

## Links created by install.sh

From the clone you installed it with:

```bash
cd ~/devline-harness
git pull
bash install.sh --uninstall
```

It removes the links and the two hooks that `install.sh` created, and keeps a copy of `settings.json`. Your measurements, in `~/.local/share/devline-harness/`, are not touched, and the plugin uses them. Then [install the plugin](../../README.md#2-install-the-plugin).

If it ends with "NOT finished", it found something it did not create. It tells you what, and leaves it as it was. If it is a hook you had changed by hand, remove it from `~/.claude/settings.json`: it runs a file that is no longer there.

## Real folders

`install.sh --uninstall` does not delete or change them, nor the hooks that run from `~/.claude/harness`: they could be in use, or be yours. It only tells you which ones they are. You decide when to take them out, by hand:

1. Look at what is inside each one, in case you changed something or it is not from the harness.
2. Move them out of `~/.claude`, instead of deleting them: `harness`, `skills/forge`, `skills/land`, `skills/polish`, `skills/calibrate` and the agents that came with it.
3. In `~/.claude/settings.json`, remove the hooks that run `protect-tests.sh` and `stop-check.sh`. Without the `harness` folder they would fail.
4. [Install the plugin](../../README.md#2-install-the-plugin) and open a new session of `claude`.

If those folders had measurements or settings inside, the plugin does not read them: it uses `~/.local/share/devline-harness/`.

While the two are together, `/forge` runs the skill in `~/.claude/skills`, and `/devline:forge` runs the plugin's. The same happens with `/land`, `/polish` and `/calibrate`. `/devline:setup` tells you what is still there, and deletes nothing.
