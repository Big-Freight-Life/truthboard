#!/usr/bin/env bash
# Applies a review verdict to a PR: sets or clears gate:blocking and creates/updates the ONE verdict comment for the head.
# Usage: review-apply.sh <PR> <sha> <comment-input.json>. Called by review-run.sh.
# Fails closed: if it ends any way other than a completed verdict, the head it was applying a verdict to is blocked.
# shellcheck disable=SC2016  # the node -e programs are single-quoted on purpose
set -uo pipefail
GATE_CODE="${GATE_CODE:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
pr="${1:-}"; sha="${2:-}"; input="${3:-}"
case "$pr" in ''|*[!0-9]*) echo "usage: review-apply.sh <PR> <sha> <input.json>" >&2; exit 2;; esac
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] && [ -f "$input" ] || { echo "usage: review-apply.sh <PR> <sha> <input.json>" >&2; exit 2; }
: "${GATE_ROOT:?}"
die() { echo "review: $*" >&2; exit 2; }
lib() { node "$GATE_CODE/review-lib.mjs" "$@"; }
cd "$GATE_ROOT" || exit 2
slug="$(gh repo view --json nameWithOwner -q .nameWithOwner)" || die "could not read the repository"
work="$(mktemp -d "${TMPDIR:-/tmp}/review-apply.XXXXXX")"
finished=0
# shellcheck disable=SC2329  # invoked by the EXIT trap
cleanup() {
  local rc=$?
  if [ "$finished" -ne 1 ] && [ "$rc" -ne 0 ]; then
    if [ "$(gh pr view "$pr" --json headRefOid -q .headRefOid 2>/dev/null)" = "$sha" ]; then
      gh label create gate:blocking --force --color B60205 --description "A confirmed critical or important review finding is open" >/dev/null 2>&1 || true
      gh pr edit "$pr" --add-label gate:blocking >/dev/null 2>&1 && echo "review did not complete: gate:blocking set on #$pr" >&2
    fi
  fi
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
node -e '
const i = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
process.stdout.write(String(i.reviewFailed || (i.confirmed || []).length || (i.unverified || []).length ? 1 : 0));' "$input" >"$work/blocking" || die "could not read the verdict input"
blocking="$(cat "$work/blocking")"
lib comment "$input" >"$work/comment.md" || die "could not render the verdict comment"

# Apply only if the head has not moved: a moved head restarts the review, and this verdict is about the old one.
now="$(gh pr view "$pr" --json headRefOid -q .headRefOid)" || die "could not re-read the PR head"
if [ "$now" != "$sha" ]; then finished=1; echo "head moved to $now during the review; label and comment not touched. Re-run."; exit 1; fi

labels="$(gh pr view "$pr" --json labels -q '.labels[].name')" || die "could not read labels"
has_label=0; printf '%s\n' "$labels" | grep -qx 'gate:blocking' && has_label=1
block_again() { gh pr edit "$pr" --add-label gate:blocking >/dev/null 2>&1; finished=1; echo "head moved during the review; gate:blocking kept for the new head. Re-run." >&2; exit 1; }
head_is_ours() { [ "$(gh pr view "$pr" --json headRefOid -q .headRefOid 2>/dev/null)" = "$sha" ]; }
if [ "$blocking" = 1 ]; then
  gh label create gate:blocking --force --color B60205 --description "A confirmed critical or important review finding is open" >/dev/null 2>&1 || true
  gh pr edit "$pr" --add-label gate:blocking >/dev/null || die "could not add the gate:blocking label"
elif [ "$has_label" = 1 ]; then
  gh pr edit "$pr" --remove-label gate:blocking >/dev/null || die "could not remove the gate:blocking label"
fi
# The label belongs to the PR, not to a head, and GitHub cannot bind a label change to a head. So check again after
# touching it, and again after the comment: if the head moved, the new head is unreviewed and must stay blocked.
head_is_ours || block_again

# One comment per head sha: update ours if it exists. Only a comment written by the same account counts.
me="$(gh api user -q .login)" || die "could not read the current user"
existing="$(gh api "repos/$slug/issues/$pr/comments" --paginate --slurp 2>/dev/null | node -e '
const [me, sha] = process.argv.slice(1);
let pages = []; try { pages = JSON.parse(require("fs").readFileSync(0, "utf8")); } catch {}
const mark = `<!-- truthboard-gate-verdict sha=${sha} -->`;
const hit = pages.flat().reverse().find((c) => c?.user?.login === me && typeof c.body === "string" && c.body.startsWith(mark));
if (hit) console.log(hit.id);' "$me" "$sha")" || die "could not list comments"
if [ -n "$existing" ]; then gh api -X PATCH "repos/$slug/issues/comments/$existing" -F "body=@$work/comment.md" >/dev/null || die "could not update the verdict comment"
else gh api "repos/$slug/issues/$pr/comments" -F "body=@$work/comment.md" >/dev/null || die "could not post the verdict comment"; fi
head_is_ours || block_again

finished=1
if [ "$blocking" = 1 ]; then echo "BLOCKING: gate:blocking set on #$pr; verdict comment posted"; exit 1; fi
echo "no blocking findings; gate:blocking cleared; verdict comment posted"
