#!/bin/zsh
# Plan (and with --yes, do) the cleanup after a batch of agents:
#   - warm servers web-test-loop started that are still running, or whose
#     checkout no longer exists
#   - stale git worktree records (`git worktree prune`)
#   - leftover log directories of servers that are gone
# Prints a PLAN and changes nothing unless --yes is given.
#
#   prune.sh            plan
#   prune.sh --yes      do it
#   prune.sh --keep-current   with --yes, leave this checkout's server running
set -uo pipefail
yes=0; keep_current=0
for a in "$@"; do
  case "$a" in
    --yes) yes=1 ;;
    --keep-current) keep_current=1 ;;
    *) echo "prune: unknown option $a" >&2; exit 2 ;;
  esac
done
ROOT=/tmp/web-test-loop
HERE="${0:A:h}"
current="$(git rev-parse --show-toplevel 2>/dev/null || true)"
current_dir=""
if [[ -n "$current" && -f "$current/.web-test-loop.conf" ]]; then
  current_dir="$( (source "$HERE/lib/config.zsh" && print -r -- "$WTL_LOG_DIR") 2>/dev/null )"
fi

echo "PLAN"
found=0
for dir in "$ROOT"/*(N/); do
  pidf="$dir/server.pid"
  if [[ -f "$pidf" ]] && kill -0 "$(<"$pidf")" 2>/dev/null; then
    pid="$(<"$pidf")"
    if (( keep_current )) && [[ "$dir" == "$current_dir" ]]; then
      echo "  keep   server pid $pid ($dir) — current checkout"
      continue
    fi
    echo "  stop   server pid $pid ($dir)"
    found=1
    (( yes )) && { kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null; rm -f "$pidf"; }
  else
    echo "  remove logs $dir (no running server)"
    found=1
    (( yes )) && rm -rf "$dir"
  fi
done
if [[ -n "$current" ]]; then
  stale="$(git -C "$current" worktree prune --dry-run -v 2>&1)"
  if [[ -n "$stale" ]]; then
    echo "  prune  worktree records:"; print -r -- "$stale" | sed 's/^/           /'
    found=1
    (( yes )) && git -C "$current" worktree prune
  fi
fi
(( found )) || echo "  nothing to clean"
(( yes )) || echo "Nothing changed. Re-run with --yes to apply."
