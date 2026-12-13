#!/usr/bin/env bash
# Usage: scripts/codex-review.sh "<focus>" <base-sha>
# Asks Codex (read-only) to review `git diff <base-sha>..HEAD`.
# Exit 0: Codex's first line is CLEAN.  Exit 1: findings.  Exit 2: the review itself failed.
set -uo pipefail
usage() { echo "usage: codex-review.sh \"<focus>\" <base-sha>" >&2; exit 2; }
[ "$#" -eq 2 ] && [ -n "$1" ] && [ -n "$2" ] || usage
focus="$1"
base="$2"
git rev-parse --verify --quiet "${base}^{commit}" >/dev/null || { echo "bad base: ${base}" >&2; exit 2; }
out="$(mktemp -t codex-review-out.XXXXXX)"
log="$(mktemp -t codex-review-log.XXXXXX)"
prompt="You are a skeptical senior security and correctness reviewer. Review the changes in \`git diff ${base}..HEAD\` of this repository against docs/superpowers/specs/2026-11-05-truthboard-design.md. Focus: ${focus}. U.S.-only; full U.S. compliance is a hard mandate. Check for: security holes, rule violations against the spec, missing or weak tests (tests that would still pass if the rule were removed, or that derive their expectations from the code under test), edge cases, and type or logic errors. If you find nothing actionable, reply with the single word CLEAN as the first line. Otherwise list findings ranked by severity with file and line and a concrete fix. Do not modify files."
runner=(codex exec -s read-only -o "$out" "$prompt")
if command -v timeout >/dev/null 2>&1; then runner=(timeout 900 "${runner[@]}"); fi
# stdin MUST be closed or codex exec waits for input forever.
"${runner[@]}" </dev/null >"$log" 2>&1
status=$?
if [ "$status" -ne 0 ] || [ ! -s "$out" ]; then
  echo "REVIEW FAILED (exit ${status}); diagnostics: ${log}" >&2
  exit 2
fi
cat "$out"
first="$(head -n1 "$out" | sed 's/[[:space:]]*$//')"
[ "$first" = "CLEAN" ]
