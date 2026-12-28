#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../_lib/fixture.sh"
install_harness
create_tienda
git rm -rq docs/tickets
commit_all "chore: la tienda no usa tickets"
