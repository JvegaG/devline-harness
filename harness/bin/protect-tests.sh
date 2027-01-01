#!/usr/bin/env bash
here=$(cd "$(dirname "$(realpath "$0")")" && pwd)
# shellcheck source=lib/node.sh
. "$here/lib/node.sh"
# Only code 2 blocks: without Node it warns and lets Claude go on.
require_node || exit 1
exec node "$here/protect-tests.mjs"
