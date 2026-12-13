#!/usr/bin/env bash
# The only merge path. Usage: scripts/merge.sh <PR>. Loads its logic from origin/main (see scripts/gate.sh).
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
cd "$root"
git fetch --quiet origin main
ref="origin/main"   # no override: the merge path must not be weakened from the outside
code="$(mktemp -d "${TMPDIR:-/tmp}/merge-code.XXXXXX")"
trap 'rm -rf "$code"' EXIT
git cat-file -e "$ref:scripts/gate/merge-run.sh" 2>/dev/null || { echo "$ref has no scripts/gate/merge-run.sh" >&2; exit 2; }
git archive "$ref" scripts/gate | tar -x -C "$code"
GATE_ROOT="$root" GATE_CODE="$code/scripts/gate" bash "$code/scripts/gate/merge-run.sh" "$@"
