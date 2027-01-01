#!/usr/bin/env bash
# The harness is installed as a Claude Code plugin. This script only takes out the installation
# that earlier versions made in ~/.claude, and manages the optional guards.
set -euo pipefail

usage() {
  cat <<'TEXT'
The harness is now a Claude Code plugin. To install it, open claude and write:

  /plugin install devline --marketplace JvegaG/devline-harness

Usage of this script: bash install.sh <option>

  --uninstall         takes out the links and hooks it used to create in ~/.claude. Your data and everything else stay
  --guards            shows the optional permission guards and changes nothing
  --guards <groups>   adds those groups, separated by commas: merge, secrets, discard
  --remove-guards     takes out the guards it added
  --help              shows this
TEXT
}

# Before looking at the machine: a doubt about the options must not depend on it, nor change anything.
unknown() { echo "Unknown option: '$1'. Nothing was changed." >&2; usage >&2; exit 1; }
action="${1-}"
case "$action" in
  --guards | --remove-guards) ;;
  --uninstall) [ $# -eq 1 ] || unknown "$2" ;;
  -h | --help) [ $# -eq 1 ] || unknown "$2"; usage; exit 0 ;;
  *) [ $# -eq 0 ] || unknown "$1"; echo "Nothing was installed." >&2; usage >&2; exit 1 ;;
esac

src="$(cd "$(dirname "$0")" && pwd -P)"
setup="$src/harness/bin/setup.mjs"
settings="$HOME/.claude/settings.json"
# shellcheck source=harness/bin/lib/node.sh
. "$src/harness/bin/lib/node.sh"
require_node

case "$action" in
  --guards) shift; exec node "$setup" guards "$settings" "$@" ;;
  --remove-guards) shift; exec node "$setup" guards "$settings" --remove "$@" ;;
esac

guide="https://github.com/JvegaG/devline-harness/blob/main/docs/en/migrating.md"
finished=yes
# Code 2 says that something was left on purpose; any other one is a failure.
take_out() {
  local code=0
  node "$setup" uninstall "$1" || code=$?
  case "$code" in 0) ;; 2) finished=no ;; *) exit "$code" ;; esac
}

echo "Looking for what install.sh created"
take_out "$settings"
# Whoever keeps their settings in another folder was told to copy the hooks there.
other="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"
if ! [ "$other" -ef "$settings" ] && [ "$other" != "$settings" ]; then take_out "$other"; fi

if [ "$finished" = no ]; then
  echo "NOT finished: what is listed above is still in place, and this script does not touch it. What to do: $guide" >&2
  exit 2
fi

data="${HARNESS_DATA_DIR:-.local/share/devline-harness}"
case "$data" in /*) ;; *) data="$HOME/$data" ;; esac
if [ -d "$data" ]; then echo "Your measurements, lessons and profiles stay in $data: the plugin uses the same folder."; fi
if [ -e "$data/guards.json" ]; then echo "The guards you added stay too. To take them out: bash install.sh --remove-guards"; fi
echo "Now open claude and write: /plugin install devline --marketplace JvegaG/devline-harness"
