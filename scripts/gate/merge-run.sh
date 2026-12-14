#!/usr/bin/env bash
# The only merge path. Loaded from origin/main by scripts/merge.sh. Usage: merge-run.sh <PR>
# Refuses unless, on the PR's CURRENT head: a local status (gate/mac or gate/local) is success, CI passed (the newest
# GitHub Actions `verify` check run of the `ci` workflow on that exact sha concluded success; see ci-check.mjs), the
# head has a clean review verdict, and no gate:blocking label is present. A human must type the confirmation at a
# terminal; there is no --yes and no --force. A PR that changes CI or the gate itself (it could weaken its own check)
# also needs a second typed phrase. Merges with --match-head-commit so a head that moves after the check cannot be
# merged unreviewed.
set -uo pipefail
GATE_CODE="${GATE_CODE:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
pr="${1:-}"
case "$pr" in ''|*[!0-9]*) echo "usage: merge.sh <PR number>" >&2; exit 2;; esac
[ "$#" -eq 1 ] || { echo "merge.sh takes only a PR number (no flags)" >&2; exit 2; }
: "${GATE_ROOT:?GATE_ROOT is set by scripts/merge.sh}"
for tool in git gh node; do command -v "$tool" >/dev/null || { echo "missing tool: $tool" >&2; exit 2; }; done
# shellcheck source=merge.conf
. "$GATE_CODE/merge.conf"
cd "$GATE_ROOT" || exit 2

die() { echo "REFUSED: $*" >&2; exit 1; }
work="$(mktemp -d "${TMPDIR:-/tmp}/merge-run.XXXXXX")" || die "mktemp failed"
trap 'rm -rf "$work"' EXIT

slug="$(gh repo view --json nameWithOwner -q .nameWithOwner)" || die "gh repo view failed"

# Everything that must hold on the PR's current head. Called before the prompt and again right before merging, so a
# status reset or a new blocking label that lands while the human is deciding is caught.
check_gates() {
  local info state draft base statuses labels grep_rc
  info="$(gh pr view "$pr" --json state,isDraft,baseRefName,headRefOid -q '[.state, (.isDraft|tostring), .baseRefName, .headRefOid] | join(" ")')" || die "gh pr view failed"
  read -r state draft base sha <<<"$info"
  [ "$state" = OPEN ] || die "PR #$pr is $state"
  [ "$draft" = false ] || die "PR #$pr is a draft"
  [ "$base" = main ] || die "PR #$pr targets '$base', not main (a stacked PR must be retargeted first)"
  statuses="$(gh api "repos/$slug/commits/$sha/status" | node "$GATE_CODE/status-lines.mjs" "$sha")" || die "could not read statuses for $sha"
  # A context passes only if it is listed and EVERY entry for it is success (an older success cannot mask a newer failure).
  ctx_ok() { printf '%s\n' "$statuses" | awk -F'\t' -v c="$1" '$1==c {n++; if ($2=="success") ok++} END {exit !(n>0 && n==ok)}'; }
  local_ctx=""
  for c in gate/mac gate/local; do
    if printf '%s\n' "$statuses" | awk -F'\t' -v c="$c" '$1==c {f=1} END {exit !f}'; then
      ctx_ok "$c" || die "$c is not success on head $sha"
      local_ctx="$c"
    fi
  done
  [ -n "$local_ctx" ] || die "no gate/mac or gate/local status on head $sha"
  # CI is the cloud half. Any API error, a missing run or a run that is not success refuses.
  local ci
  gh api "repos/$slug/commits/$sha/check-runs?check_name=verify&filter=all&per_page=100" --paginate --slurp >"$work/checks.json" || die "could not read check runs for $sha"
  gh api "repos/$slug/actions/runs?head_sha=$sha&per_page=100" --paginate --slurp >"$work/workflows.json" || die "could not read workflow runs for $sha"
  ci="$(node "$GATE_CODE/ci-check.mjs" "$sha" "$work/checks.json" "$work/workflows.json")" || die "CI (ci / verify) has not passed on head $sha: ${ci:-unreadable}"
  labels="$(gh pr view "$pr" --json labels -q '.labels[].name')" || die "could not read labels"
  printf '%s\n' "$labels" | grep -qx 'gate:blocking'; grep_rc=$?
  case "$grep_rc" in
    0) die "gate:blocking is set: a confirmed critical or important finding is open";;
    1) ;;
    *) die "could not evaluate labels (grep exit $grep_rc)";;
  esac
  # The label alone cannot show that THIS head was reviewed. Require the head's own verdict comment, written by this account.
  local me comments verdict
  me="$(gh api user -q .login)" || die "could not read the current user"
  comments="$(gh api "repos/$slug/issues/$pr/comments" --paginate --slurp)" || die "could not read the PR comments"
  verdict="$(printf '%s' "$comments" | node "$GATE_CODE/review-lib.mjs" verdict-for /dev/stdin "$me" "$sha")" || true
  [ "$verdict" = clean ] || die "no clean review verdict for head $sha from $me (result: ${verdict:-unreadable}); run scripts/review.sh $pr"
}

# Files in this PR that change CI or the gate. Such a PR could weaken the very check it is judged by, so a person must
# say explicitly that they read those changes. The PR head is fetched so the diff is the PR's own, against origin/main.
sensitive_files() {
  git fetch --quiet origin main "refs/pull/$pr/head" || die "could not fetch main and the head of PR #$pr"
  git cat-file -e "$sha^{commit}" 2>/dev/null || die "head $sha is not available after fetching PR #$pr"
  git diff --name-only -z "origin/main...$sha" >"$work/files" || die "could not list the files PR #$pr changes"
  sensitive=()
  local f
  while IFS= read -r -d '' f; do
    case "$f" in
      .github/workflows/*|.github/actions/*|scripts/ci/*|scripts/gate/*|scripts/merge.sh|scripts/gate.sh|scripts/review.sh) sensitive+=("$f");;
    esac
  done <"$work/files"
}

check_gates
sensitive_files
title="$(gh pr view "$pr" --json title -q .title)"
short="${sha:0:12}"
echo "PR #$pr: $title"
echo "head $sha: $local_ctx=success, CI verify=success, clean review verdict, no blocking label"
[ "${DEPLOYS_PRODUCTION:-0}" = 1 ] && echo "WARNING: merging to main deploys PRODUCTION."
# The confirmation is read from the controlling terminal itself, not stdin, so a pipe, a redirect or a shell without a
# terminal cannot supply it.
exec 3</dev/tty 2>/dev/null || die "a human must confirm at a terminal; there is no controlling terminal"
[ -t 1 ] || die "a human must confirm at a terminal; output is not one"
override="I reviewed the CI and gate changes"
if [ "${#sensitive[@]}" -gt 0 ]; then
  echo "This PR changes CI or the merge gate, so it could weaken its own check:"
  printf '  %q\n' "${sensitive[@]}"
  printf 'Read those changes, then type "%s": ' "$override"
  read -r -u 3 answer
  [ "$answer" = "$override" ] || die "CI and gate changes not confirmed"
fi
printf 'Type "merge #%s %s" to merge that exact head: ' "$pr" "$short"
read -r -u 3 answer
[ "$answer" = "merge #$pr $short" ] || die "not confirmed"

before="$sha"
check_gates
[ "$sha" = "$before" ] || die "head moved to $sha after you confirmed $before; re-run the gate"
gh pr merge "$pr" --merge --match-head-commit "$sha" || die "gh pr merge failed"

# Re-check main afterwards.
git fetch --quiet origin main || die "merged, but could not fetch main to re-check"
if git merge-base --is-ancestor "$sha" origin/main; then
  echo "merged: origin/main is now $(git rev-parse --short origin/main) and contains $sha"
else
  echo "WARNING: PR reports merged but origin/main does not contain $sha. Investigate before doing anything else." >&2
  exit 1
fi
[ "${DEPLOYS_PRODUCTION:-0}" = 1 ] && echo "NOTE: this merge triggered a PRODUCTION deploy; verify it."
exit 0
