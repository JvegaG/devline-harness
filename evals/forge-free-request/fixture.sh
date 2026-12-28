#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../_lib/fixture.sh"
install_harness
create_tienda
git rm -rq docs/tickets
sed -i.bak -e '/docs\/tickets/d' -e 's/<N>-<slug>/<slug>/' AGENTS.md && rm AGENTS.md.bak
commit_all "chore: la tienda no usa tickets"
