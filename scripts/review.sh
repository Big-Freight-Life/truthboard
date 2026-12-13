#!/usr/bin/env bash
# Independent review + per-finding verification of a PR head. Usage: scripts/review.sh <PR>.
# Loads its logic from origin/main (see scripts/gate.sh): a PR cannot weaken its own review.
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
cd "$root"
git fetch --quiet origin main
ref="origin/main"   # no override
code="$(mktemp -d "${TMPDIR:-/tmp}/review-code.XXXXXX")"
trap 'rm -rf "$code"' EXIT
git cat-file -e "$ref:scripts/gate/review-run.sh" 2>/dev/null || { echo "$ref has no scripts/gate/review-run.sh" >&2; exit 2; }
git archive "$ref" scripts/gate | tar -x -C "$code"
GATE_ROOT="$root" GATE_CODE="$code/scripts/gate" bash "$code/scripts/gate/review-run.sh" "$@"
