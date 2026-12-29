#!/usr/bin/env bash
here=$(cd "$(dirname "$(realpath "$0")")" && pwd)
exec node "$here/protect-tests.mjs"
