#!/usr/bin/env bash
# Shared fixture of the evals. The fixture.sh of each case loads it with `source`.
# It runs outside the sandbox, in the empty workspace of the run, with HOME pointing to the temporary home.

lib_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
plugin_root="$(cd "$lib_dir/../.." && pwd)"
ledger=".sandbox/ledger/events.jsonl"

# The skills call ~/.claude/harness. The data and the cache are linked to the workspace because that is where
# Bash can write inside the sandbox and where the graders can read.
install_harness() {
  if [ -e "$HOME/.claude/harness" ]; then
    echo "fixture: $HOME already has a harness; this script only runs with a temporary HOME (claude plugin eval --scaffold)" >&2
    exit 1
  fi
  mkdir -p "$HOME/.claude" "$HOME/.local/share" "$HOME/.cache" .sandbox/ledger .sandbox/lessons .sandbox/scratch/harness
  cp -R "$plugin_root/harness" "$HOME/.claude/harness"
  ln -s "$PWD/.sandbox" "$HOME/.local/share/devline-harness"
  ln -s "$PWD/.sandbox/scratch/harness" "$HOME/.cache/devline-harness"
}

create_shop() {
  git init -q -b main .
  git config user.email eval@example.invalid
  git config user.name "Eval Fixture"
  printf '%s\n' '.sandbox/' '.harness-out/' '.bash*' '.z*' '.profile' '.gitconfig' '.gitmodules' '.ripgreprc' '.mcp.json' '.eval-artifacts' '.claude/' '.vscode/' '.idea/' >> .git/info/exclude
  overlay shop
  commit_all "chore: shop base"
}

overlay() {
  cp -R "$lib_dir/$1/." .
}

commit_all() {
  git add -A
  git commit -q -m "$1"
}

# Branch of ticket 7 with the requested variants of the code and the tests.
coupon_branch() {
  local code="$1" tests="$2"
  git checkout -q -b feat/7-coupon
  cp "$lib_dir/$code/src/cart.js" src/cart.js
  cp "$lib_dir/$tests/test/cart.test.js" test/cart.test.js
  commit_all "feat(cart): percentage discount coupon (#7)"
}

forge_state() {
  mkdir -p .harness-out
  cat > .harness-out/forge-forge-shop-7.json
}

ledger_iter() {
  local round="$1"
  printf '{"ts":"2026-12-10T10:0%s:00.000Z","type":"iter","harness":"forge","run":"forge-shop-7","repo":"shop","lang":"js","round":%s,"agent":"implementer","task":"src","cause":"gate","reason":"applyCoupon accepts percent > 100: the range test still fails","fix":"src/cart.js: validate 0 <= percent <= 100 and throw RangeError"}\n' "$round" "$round" >> "$ledger"
}
