#!/usr/bin/env bash
# Fixture común de las evals. Lo carga el fixture.sh de cada caso con `source`.
# Corre fuera del sandbox, en el workspace vacío del run, con HOME apuntando al home temporal.

lib_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
plugin_root="$(cd "$lib_dir/../.." && pwd)"
ledger=".sandbox/ledger/events.jsonl"

# Las skills llaman a ~/.claude/harness. Los datos y el caché se enlazan al workspace porque es donde
# Bash puede escribir dentro del sandbox y donde los graders pueden leer.
install_harness() {
  if [ -e "$HOME/.claude/harness" ]; then
    echo "fixture: $HOME ya tiene un harness; este script solo se lanza con un HOME temporal (claude plugin eval --scaffold)" >&2
    exit 1
  fi
  mkdir -p "$HOME/.claude" "$HOME/.local/share" "$HOME/.cache" .sandbox/ledger .sandbox/lessons .sandbox/scratch/harness
  cp -R "$plugin_root/harness" "$HOME/.claude/harness"
  ln -s "$PWD/.sandbox" "$HOME/.local/share/devline-harness"
  ln -s "$PWD/.sandbox/scratch/harness" "$HOME/.cache/devline-harness"
}

create_tienda() {
  git init -q -b main .
  git config user.email eval@example.invalid
  git config user.name "Eval Fixture"
  printf '%s\n' '.sandbox/' '.harness-out/' '.bash*' '.z*' '.profile' '.gitconfig' '.gitmodules' '.ripgreprc' '.mcp.json' '.eval-artifacts' '.claude/' '.vscode/' '.idea/' >> .git/info/exclude
  overlay tienda
  commit_all "chore: tienda base"
}

overlay() {
  cp -R "$lib_dir/$1/." .
}

commit_all() {
  git add -A
  git commit -q -m "$1"
}

# Rama del ticket 7 con la variante de código y la de tests que se pidan.
coupon_branch() {
  local code="$1" tests="$2"
  git checkout -q -b feat/7-coupon
  cp "$lib_dir/$code/src/cart.js" src/cart.js
  cp "$lib_dir/$tests/test/cart.test.js" test/cart.test.js
  commit_all "feat(cart): cupón de descuento porcentual (#7)"
}

forge_state() {
  mkdir -p .harness-out
  cat > .harness-out/forge-forge-tienda-7.json
}

ledger_iter() {
  local round="$1"
  printf '{"ts":"2026-12-10T10:0%s:00.000Z","type":"iter","harness":"forge","run":"forge-tienda-7","repo":"tienda","lang":"js","round":%s,"agent":"implementer","task":"src","cause":"gate","reason":"applyCoupon acepta percent > 100: el test de rango sigue en rojo","fix":"src/cart.js: validar 0 <= percent <= 100 y lanzar RangeError"}\n' "$round" "$round" >> "$ledger"
}
