#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../_lib/fixture.sh"
install_harness
create_shop
coupon_branch coupon-buggy coupon-buggy
