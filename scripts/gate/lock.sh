#!/usr/bin/env bash
# Single-holder lock for the gate. The lock is a symlink whose target is "<pid>@<process start time>".
# Creating it is atomic (ln -s fails if it exists); the start time defeats PID reuse.
# Source this file; it defines functions only.

gate_proc_start() { LC_ALL=C ps -o lstart= -p "$1" 2>/dev/null | sed -e 's/^ *//' -e 's/ *$//' -e 's/  */_/g'; }

gate_lock_identity() { printf '%s@%s' "$1" "$(gate_proc_start "$1")"; }

# 0 when the identity names a live process with the recorded start time.
gate_lock_holder_alive() {
  local pid="${1%%@*}" started="${1#*@}"
  [ -n "$pid" ] && [ -n "$started" ] || return 1
  [ "$(gate_proc_start "$pid")" = "$started" ]
}

# Remove the lock only if it still names the holder we judged dead. A mkdir guard serialises breakers, so a breaker
# cannot delete a fresh lock another process took after the stale one was removed.
gate_lock_break_stale() {
  local path="$1" judged="$2" now
  mkdir "$path.breaking" 2>/dev/null || return 0
  now="$(readlink "$path" 2>/dev/null || true)"
  [ "$now" = "$judged" ] && rm -f "$path"
  rmdir "$path.breaking" 2>/dev/null || true
}

# gate_lock_acquire <path> <owner-pid> <timeout-seconds>. Returns 0 holding the lock, 1 on timeout.
gate_lock_acquire() {
  local path="$1" owner="$2" timeout="$3" me holder waited=0 announced=0
  me="$(gate_lock_identity "$owner")"
  case "$me" in *@) echo "cannot read the start time of pid $owner" >&2; return 2;; esac
  while :; do
    if ln -s "$me" "$path" 2>/dev/null; then return 0; fi
    holder="$(readlink "$path" 2>/dev/null || true)"
    if [ -n "$holder" ] && ! gate_lock_holder_alive "$holder"; then
      gate_lock_break_stale "$path" "$holder"
      continue
    fi
    if [ "$announced" -eq 0 ]; then echo "gate busy (held by ${holder:-unknown}); waiting for the lock" >&2; announced=1; fi
    [ "$waited" -lt "$timeout" ] || return 1
    sleep 1; waited=$((waited + 1))
  done
}

# Release only a lock this owner holds.
gate_lock_release() {
  local path="$1" owner="$2" holder
  holder="$(readlink "$path" 2>/dev/null || true)"
  [ "$holder" = "$(gate_lock_identity "$owner")" ] && rm -f "$path"
  return 0
}
