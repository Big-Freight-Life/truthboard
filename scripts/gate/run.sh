#!/usr/bin/env bash
# The gate. Loaded from origin/main by scripts/gate.sh, so a PR cannot weaken it.
# Usage: run.sh <PR>.  Env: GATE_ROOT (repo checkout), GATE_CODE (this dir), GATE_BASE_REF, GATE_LOCK_TIMEOUT,
#   GATE_ONLY / GATE_STAGES_FILE / GATE_NO_POST (any of these makes the run partial: it never posts a status).
set -uo pipefail
GATE_CODE="${GATE_CODE:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
export GATE_CODE
# shellcheck source=lock.sh
. "$GATE_CODE/lock.sh"

pr="${1:-}"
case "$pr" in ''|*[!0-9]*) echo "usage: gate.sh <PR number>" >&2; exit 2;; esac
: "${GATE_ROOT:?GATE_ROOT is set by scripts/gate.sh}"
GATE_BASE_REF="${GATE_BASE_REF:-origin/main}"; export GATE_BASE_REF
partial=0
[ -n "${GATE_ONLY:-}${GATE_STAGES_FILE:-}${GATE_NO_POST:-}" ] && partial=1
export GATE_STAGES_FILE="${GATE_STAGES_FILE:-$GATE_CODE/stages.txt}"
for tool in git gh node npm; do command -v "$tool" >/dev/null || { echo "missing tool: $tool" >&2; exit 2; }; done

cd "$GATE_ROOT" || exit 2
common="$(git rev-parse --path-format=absolute --git-common-dir)"
lockfile="$common/gate.lock"
work=""; worktree=""; group=""; locked=0; sha=""

kill_group() {
  [ -n "$group" ] || return 0
  kill -TERM -- "-$group" 2>/dev/null || true
  local n=0
  while kill -0 -- "-$group" 2>/dev/null && [ "$n" -lt 20 ]; do sleep 0.5; n=$((n + 1)); done
  kill -KILL -- "-$group" 2>/dev/null || true
  n=0
  while kill -0 -- "-$group" 2>/dev/null && [ "$n" -lt 20 ]; do sleep 0.5; n=$((n + 1)); done
}
cleanup() {
  kill_group
  if [ -n "$worktree" ]; then git -C "$GATE_ROOT" worktree remove --force "$worktree" >/dev/null 2>&1 || true; fi
  # Keep the stage logs: a failure must stay diagnosable after the worktree is gone.
  if [ -n "$work" ] && [ -d "$work/logs" ] && [ -n "${sha:-}" ]; then
    keep="${GATE_RUNS_DIR:-$HOME/.cache/truthboard-gate/runs}/pr${pr}-${sha:0:12}"
    rm -rf "$keep"; mkdir -p "$keep" && cp -R "$work/logs/." "$keep/" && cp "$work/results.tsv" "$work/ratchet.txt" "$keep/" 2>/dev/null
    echo "logs kept in $keep"
  fi
  [ -n "$work" ] && rm -rf "$work"
  [ "$locked" -eq 1 ] && gate_lock_release "$lockfile" "$$"
  return 0
}
on_signal() { echo; echo "gate interrupted ($1): stopping the whole process group"; exit "$2"; }
trap cleanup EXIT
trap 'on_signal INT 130' INT
trap 'on_signal TERM 143' TERM
trap 'on_signal HUP 129' HUP

gate_lock_acquire "$lockfile" "$$" "${GATE_LOCK_TIMEOUT:-3600}"; rc=$?
[ "$rc" -eq 0 ] || { echo "could not take the gate lock (rc=$rc)" >&2; exit 2; }
locked=1

# Resolved only after the lock is held, so a waiting run gates the PR's latest head.
info="$(gh pr view "$pr" --json headRefOid,state,baseRefName -q '.state + " " + .headRefOid + " " + .baseRefName')" || { echo "gh pr view failed" >&2; exit 2; }
read -r state sha base <<<"$info"
[ "$state" = OPEN ] || { echo "PR #$pr is $state, not OPEN" >&2; exit 2; }
echo "PR #$pr head $sha (base $base)"
git fetch --quiet origin "refs/pull/$pr/head" "$base" || { echo "git fetch failed" >&2; exit 2; }
git cat-file -e "$sha^{commit}" 2>/dev/null || { echo "head $sha not fetched (the PR moved while fetching); re-run" >&2; exit 2; }

work="$(mktemp -d "${TMPDIR:-/tmp}/gate.XXXXXX")"
worktree="$work/tree"
git worktree add --detach --quiet "$worktree" "$sha" || { echo "worktree add failed" >&2; exit 2; }
# Toolchain: the node and npm the project pins (.nvmrc, engines.npm), installed once into a cache and put first on PATH.
# Whatever node the machine defaults to is irrelevant: check-deps rejects any other version.
if [ -z "${GATE_NO_TOOLCHAIN:-}" ] && [ -f "$worktree/.nvmrc" ]; then
  want_node="$(tr -d '[:space:]' <"$worktree/.nvmrc")"
  want_npm="$(node -p "require('$worktree/package.json').engines.npm")"
  tc="${GATE_TOOLCHAIN_DIR:-$HOME/.cache/truthboard-gate/toolchain}/node-$want_node-npm-$want_npm"
  if [ ! -x "$tc/node_modules/.bin/node" ]; then
    echo "installing pinned toolchain node@$want_node npm@$want_npm (cached afterwards)"
    mkdir -p "$tc"
    if ! npm install --prefix "$tc" --no-audit --no-fund --silent "node@$want_node" "npm@$want_npm" >/dev/null 2>&1; then
      echo "toolchain install failed" >&2; rm -rf "$tc"; exit 2
    fi
  fi
  export PATH="$tc/node_modules/.bin:$PATH"
  echo "toolchain: node $(node -v), npm $(npm -v)"
fi
export GATE_LOGS="$work/logs" GATE_RESULTS="$work/results.tsv"
mkdir -p "$GATE_LOGS"; : >"$GATE_RESULTS"
echo "worktree $worktree (detached at $sha)"; echo "keep this machine idle while the gate runs: e2e timeouts lie otherwise"; echo

# Own process group: job control makes the background job a group leader (pgid == pid).
set -m
( cd "$worktree" && exec bash "$GATE_CODE/stages.sh" ) &
group=$!
set +m
stage_rc=0
while kill -0 "$group" 2>/dev/null; do wait "$group"; stage_rc=$?; done
group=""

# Skip ratchet. Counts come from the unit and e2e logs and may only go down.
ratchet=PASS; ratchet_note=""
baseline="$(node -p "require('$GATE_CODE/skip-baseline.json').skips")"
if skips="$(node "$GATE_CODE/skip-count.mjs" "$GATE_LOGS/unit.log" "$GATE_LOGS/e2e.log" "$GATE_LOGS/e2e-prod.log" 2>&1)" && [[ "$skips" =~ ^[0-9]+$ ]]; then
  if [ "$skips" -gt "$baseline" ]; then ratchet=FAIL; ratchet_note="$skips skipped > baseline $baseline"
  elif [ "$skips" -lt "$baseline" ]; then ratchet_note="$skips skipped < baseline $baseline: lower scripts/gate/skip-baseline.json"
  else ratchet_note="$skips skipped (baseline $baseline)"; fi
elif [ "$partial" -eq 1 ]; then ratchet=SKIP; ratchet_note="partial run"
else ratchet=FAIL; ratchet_note="$skips"; fi
printf '%-18s %s  %s\n' skip-ratchet "$ratchet" "$ratchet_note"
printf '%s\t%s\n' "$ratchet" "$ratchet_note" >"$work/ratchet.txt"

echo; echo "== summary for $sha"
cut -f1,2,3 "$GATE_RESULTS" | awk -F'\t' '{printf "%-18s %s  %ss\n",$1,$2,$3}'
printf '%-18s %s\n' skip-ratchet "$ratchet"
ok=1
[ "$stage_rc" -eq 0 ] || ok=0
[ "$ratchet" = FAIL ] && ok=0
if [ "$ok" -ne 1 ]; then echo "GATE FAILED: gate/local not posted"; exit 1; fi
if [ "$partial" -eq 1 ]; then echo "partial run: gate/local not posted"; exit 0; fi

# Post only if the head has not moved while we ran.
now="$(gh pr view "$pr" --json headRefOid -q .headRefOid)"
[ "$now" = "$sha" ] || { echo "head moved to $now during the run; not posting. Re-run." >&2; exit 1; }
slug="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
gh api "repos/$slug/statuses/$sha" -f state=success -f context=gate/local -f description="local gate passed on $(hostname -s)" >/dev/null || { echo "posting gate/local failed" >&2; exit 1; }
echo "gate/local = success on $sha"
