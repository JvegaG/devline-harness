#!/usr/bin/env bash
# Prepara Node y llama a agent.mjs, que explica los argumentos y los códigos de salida.
set -uo pipefail
here=$(cd "$(dirname "$(realpath "$0")")" && pwd)
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  # shellcheck source=/dev/null
  . "$NVM_DIR/nvm.sh" >/dev/null
  nvm use 24 >/dev/null 2>&1 || true
fi
exec node "$here/agent.mjs" "$@"
