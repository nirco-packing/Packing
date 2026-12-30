#!/usr/bin/env bash
# Runs the whole Packing dev suite (Playwright + Chromium). Exits non-zero when any test fails.
#   dev/tests/run_all.sh            all tests
#   dev/tests/run_all.sh sync       only tests whose suite or name contains "sync"
# The live-sync suites run the real packing-sync Worker locally from ../packing-sync (or $PACKING_SYNC_DIR).
set -euo pipefail
cd "$(dirname "$0")"
export NODE_PATH="${NODE_PATH:-$(npm root -g)}"
exec node run_all.js "$@"
