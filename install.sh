#!/usr/bin/env bash
# Installs the harness in ~/.claude: links skills, agents and harness to this clone,
# registers the hooks and checks the dependencies.
# It is safe to repeat. The options are in `usage`.
set -euo pipefail

usage() {
  cat <<'TEXT'
Usage: bash install.sh [option]

  (nothing)           installs the harness in ~/.claude, or repeats the install after moving the clone
  --guards            shows the optional permission guards and changes nothing
  --guards <groups>   adds those groups, separated by commas: merge, secrets, discard
  --remove-guards     takes out the guards it added
  --help              shows this
TEXT
}

# Before looking at the machine: a doubt about the options must not depend on it, nor install anything.
unknown() { echo "Unknown option: '$1'. Nothing was installed." >&2; usage >&2; exit 1; }
action="${1-install}"
case "$action" in
  --guards | --remove-guards) ;;
  -h | --help) [ $# -eq 1 ] || unknown "$2"; usage; exit 0 ;;
  *) [ $# -eq 0 ] || unknown "$1" ;;
esac

src="$(cd "$(dirname "$0")" && pwd -P)"
dest="$HOME/.claude"
stamp="$(date +%Y%m%d-%H%M%S)"
ok() { printf '  ✓ %s\n' "$1"; }
warn() { printf '  ⚠ %s\n' "$1"; }

if [ "$src" = "$(cd "$dest" 2>/dev/null && pwd -P)" ]; then
  echo "The clone cannot be ~/.claude: clone it into another folder and run install.sh again from there." >&2
  exit 1
fi

case "$action" in
  --guards) shift; exec node "$src/harness/bin/setup.mjs" guards "$dest/settings.json" "$@" ;;
  --remove-guards) shift; exec node "$src/harness/bin/setup.mjs" guards "$dest/settings.json" --remove "$@" ;;
esac

# Claude orchestrates and is the only one required: without it nobody can use the skills.
# Inside one of its sessions (CLAUDECODE) the program may not be on the PATH.
if [ -z "${CLAUDECODE:-}" ] && ! command -v claude >/dev/null; then
  echo "Claude Code is missing, and it is the one that orchestrates: install it (https://code.claude.com/docs) and run install.sh again." >&2
  exit 1
fi

link() {
  local from="$1" to="$2"
  if [ "$from" -ef "$to" ]; then return; fi
  if [ -e "$to" ] || [ -L "$to" ]; then mv "$to" "$to.bak-$stamp"; warn "$to already existed: saved as $to.bak-$stamp"; fi
  ln -s "$from" "$to"
}

node "$src/harness/bin/setup.mjs" hooks "$dest/settings.json"

echo "Agent harness → $dest"
mkdir -p "$dest/skills" "$dest/agents"
for skill in forge polish land calibrate; do link "$src/skills/$skill" "$dest/skills/$skill"; done
for agent in "$src"/agents/*.md; do link "$agent" "$dest/agents/$(basename "$agent")"; done
link "$src/harness" "$dest/harness"
ok "skills, agents and harness linked to $src"

data="${HARNESS_DATA_DIR:-.local/share/devline-harness}"
case "$data" in /*) ;; *) data="$HOME/$data" ;; esac
mkdir -p "$data/ledger" "$data/lessons" "$data/profiles"
chmod 700 "$data"
ok "your measurements, lessons and profiles: $data"

echo "Dependencies"
# 22.13 brings stripTypeScriptTypes, which bite uses to drop breaks that do not compile.
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 13) ? 0 : 1)' && ok "node $(node -v)" || warn "node $(node -v): 22.13 or later is needed"
command -v git >/dev/null && ok "git" || warn "git is missing"
command -v gitleaks >/dev/null && ok "gitleaks (second look for secrets)" || warn "gitleaks is missing: preflight looks for secrets with its own patterns only"
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then ok "gh is logged in"; else warn "gh is not installed or not logged in: /land and the sweep need it (gh auth login)"; fi
echo "Providers (Claude always orchestrates; the rest are optional)"
node "$dest/harness/bin/trust.mjs" quota | sed 's/^/  /' || true

echo "Tests"
scratch="$(mktemp -d)"; trap 'rm -rf "$scratch"' EXIT
if (cd "$dest/harness" && env -u HARNESS_LEDGER -u HARNESS_POLICY HARNESS_DATA_DIR="$scratch" node --test test/*.test.mjs >/dev/null 2>&1); then ok "harness tests are green"; else warn "some tests fail: cd ~/.claude/harness && node --test test/*.test.mjs"; fi
echo "Done. Open claude and use /forge, /land, /polish or /calibrate."
echo "Optional permission guards are available with bash install.sh --guards."
