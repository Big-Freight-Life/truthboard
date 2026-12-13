#!/bin/zsh
# Screenshot pages of the warm server — the web version of a design harness.
#
#   shot.sh <path> [<path>…] [--dark] [--light] [--phone] [--desktop] [--full]
#           [--out DIR] [--wait MS]
#
# Each path is captured for every chosen scheme (default: light and dark) and
# every chosen width (default: desktop 1280 and phone 390). Prints the PNG paths
# and any console errors, page errors and failed requests seen while loading, so
# a screenshot doubles as a smoke test. Starts the warm server if needed.
set -uo pipefail
HERE="${0:A:h}"
source "$HERE/lib/config.zsh"
zsh "$HERE/loop.sh" serve >/dev/null || { echo "web-test-loop: could not start the server" >&2; exit 4; }
cd "$REPO" && node "$HERE/shot.mjs" "$BASE_URL" "$WTL_LOG_DIR/shots" "$@"
