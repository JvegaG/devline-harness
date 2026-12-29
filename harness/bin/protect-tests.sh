#!/usr/bin/env bash
# PreToolUse hook (Edit|Write|MultiEdit|NotebookEdit): during /polish the tests are the contract and nobody touches them.
# Active only if <git-common-dir>/harness-polish.lock exists in the repo of the edited file.
input=$(cat)
file=$(printf '%s' "$input" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("tool_input",{}).get("file_path") or d.get("tool_input",{}).get("notebook_path") or "")')
[ -z "$file" ] && exit 0
# A new test can go in a folder that does not exist yet: go up to the first one that does.
dir=$(dirname "$file"); while [ ! -d "$dir" ] && [ "$dir" != "/" ] && [ "$dir" != "." ]; do dir=$(dirname "$dir"); done
common=$(git -C "$dir" rev-parse --git-common-dir 2>/dev/null) || exit 0
case "$common" in /*) ;; *) common="$dir/$common" ;; esac
[ -f "$common/harness-polish.lock" ] || exit 0
if printf '%s' "$file" | grep -qE '([.-](spec|test)\.[cm]?[jt]sx?$|/(e2e|__tests__|tests?|spec)/|/test_[^/]*\.py$|_test\.(py|go|rs)$|_(spec|test)\.rb$|Tests?\.(php|java|kt|cs)$|/src/test/|\.Tests?/|\.snap$)'; then
  echo "BLOCKED by /polish: $file is a test. Tests are the contract of the refactor and must not change. If a test looks wrong, report it to the orchestrator." >&2
  exit 2
fi
exit 0
