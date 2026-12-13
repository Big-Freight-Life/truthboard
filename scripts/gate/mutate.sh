#!/usr/bin/env bash
# The gate's mutate stage. Runs in the PR worktree. Runs only the sweeps for the areas this PR touches (selection lives in
# mutate-select.mjs, loaded from origin/main). Anything unknown, or a failure to compute the change list, runs everything.
# GATE_MUTATE_ALL=1 forces the full sweep (nightly / release use `npm run mutate`).
set -uo pipefail
: "${GATE_CODE:?}"
base="${GATE_BASE_REF:-origin/main}"
list="$(mktemp "${TMPDIR:-/tmp}/mutate-files.XXXXXX")"; trap 'rm -f "$list"' EXIT
if [ -n "${GATE_MUTATE_ALL:-}" ]; then scope=all
elif git diff --name-only -z "$base"...HEAD >"$list"; then scope="$(node "$GATE_CODE/mutate-select.mjs" <"$list")" || scope=all
else scope=all; fi
[ -n "$scope" ] || scope=all
echo "mutation scope: $scope"
case "$scope" in
  none) echo "no file in this PR can change a mutation target; sweep skipped"; exit 0;;
  all) cd packages/core && python3 scripts/mutate.py;;
  *) cd packages/core && python3 scripts/mutate.py --areas "$scope";;
esac
