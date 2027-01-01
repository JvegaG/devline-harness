# shellcheck shell=bash
# To be loaded with `source`: finds a Node the harness can use, also when it is only in nvm.

load_nvm() {
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  [ -s "$NVM_DIR/nvm.sh" ] || return 0
  # shellcheck source=/dev/null
  . "$NVM_DIR/nvm.sh" >/dev/null
  nvm use 24 >/dev/null 2>&1 || true
}

# 22.13 brings stripTypeScriptTypes, which bite uses to drop breaks that do not compile.
node_works() {
  local version major minor
  version=$(node -v 2>/dev/null) || return 1
  IFS=. read -r major minor _ <<< "${version#v}"
  [ "$major" -gt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -ge 13 ]; }
}

require_node() {
  node_works && return
  load_nvm
  node_works && return
  local found
  found=$(node -v 2>/dev/null) || found=none
  echo "devline: Node 22.13 or later is needed, and $found was found. Install it from https://nodejs.org" >&2
  return 1
}
