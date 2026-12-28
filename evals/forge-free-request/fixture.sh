#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../_lib/fixture.sh"
install_harness
create_shop
git rm -rq docs/tickets
sed -i.bak -e '/docs\/tickets/d' -e 's/<N>-<slug>/<slug>/' AGENTS.md && rm AGENTS.md.bak
commit_all "chore: the shop does not use tickets"
