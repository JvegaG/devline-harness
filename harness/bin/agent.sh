#!/usr/bin/env bash
# Sets up Node and calls agent.mjs, which explains the arguments and the exit codes.
set -uo pipefail
here=$(cd "$(dirname "$(realpath "$0")")" && pwd)
# shellcheck source=lib/node.sh
. "$here/lib/node.sh"
# Always, and not only if Node is missing: the providers can be installed in the one from nvm.
load_nvm
require_node || exit 1
exec node "$here/agent.mjs" "$@"
