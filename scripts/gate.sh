#!/usr/bin/env bash
# Local half of the merge gate. Usage: scripts/gate.sh <PR>
# Loads the gate's code from origin/main (not from the PR) so a PR cannot weaken its own gate, then runs it.
# GATE_CODE_REF overrides the ref; use it only to land or test the gate itself, and a run that does is never posted.
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
cd "$root"
git fetch --quiet origin main
ref="${GATE_CODE_REF:-origin/main}"
code="$(mktemp -d "${TMPDIR:-/tmp}/gate-code.XXXXXX")"
trap 'rm -rf "$code"' EXIT
git cat-file -e "$ref:scripts/gate/run.sh" 2>/dev/null || { echo "$ref has no scripts/gate/run.sh; to land the gate itself run with GATE_CODE_REF=HEAD" >&2; exit 2; }
git archive "$ref" scripts/gate | tar -x -C "$code"
[ -z "${GATE_CODE_REF:-}" ] || export GATE_NO_POST=1
GATE_ROOT="$root" GATE_CODE="$code/scripts/gate" bash "$code/scripts/gate/run.sh" "$@"
