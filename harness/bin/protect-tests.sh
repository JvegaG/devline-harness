#!/usr/bin/env bash
# Hook PreToolUse (Edit|Write|MultiEdit|NotebookEdit): durante /polish los tests son el contrato y no se tocan.
# Activo solo si existe <git-common-dir>/harness-polish.lock en el repo del archivo editado.
input=$(cat)
file=$(printf '%s' "$input" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("tool_input",{}).get("file_path") or d.get("tool_input",{}).get("notebook_path") or "")')
[ -z "$file" ] && exit 0
# Un test nuevo puede ir en una carpeta que aún no existe: se sube hasta la primera que sí.
dir=$(dirname "$file"); while [ ! -d "$dir" ] && [ "$dir" != "/" ] && [ "$dir" != "." ]; do dir=$(dirname "$dir"); done
common=$(git -C "$dir" rev-parse --git-common-dir 2>/dev/null) || exit 0
case "$common" in /*) ;; *) common="$dir/$common" ;; esac
[ -f "$common/harness-polish.lock" ] || exit 0
if printf '%s' "$file" | grep -qE '([.-](spec|test)\.[cm]?[jt]sx?$|/(e2e|__tests__|tests?|spec)/|/test_[^/]*\.py$|_test\.(py|go|rs)$|_(spec|test)\.rb$|Tests?\.(php|java|kt|cs)$|/src/test/|\.Tests?/|\.snap$)'; then
  echo "BLOQUEADO por /polish: $file es un test. Los tests son el contrato del refactor y no se modifican. Si un test parece mal, repórtalo al orquestador." >&2
  exit 2
fi
exit 0
