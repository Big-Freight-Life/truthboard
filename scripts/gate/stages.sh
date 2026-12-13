#!/usr/bin/env bash
# Runs the stage table inside the PR worktree (cwd). Writes one TSV line per stage to $GATE_RESULTS:
#   name <TAB> PASS|FAIL <TAB> seconds <TAB> logfile
# Env: GATE_CODE (gate code dir), GATE_LOGS (log dir), GATE_RESULTS, GATE_STAGES_FILE, GATE_ONLY (space-separated subset).
set -uo pipefail
: "${GATE_CODE:?}" "${GATE_LOGS:?}" "${GATE_RESULTS:?}" "${GATE_STAGES_FILE:?}"
strip() { sed -E $'s/\x1b\\[[0-9;]*[A-Za-z]//g'; }
failed=0
export WTL_PORT="${WTL_PORT:-3517}"   # another app can hold the default port 3217
while IFS=$'\t' read -r name cmd; do
  case "$name" in ''|'#'*) continue;; esac
  if [ -n "${GATE_ONLY:-}" ]; then case " $GATE_ONLY " in *" $name "*) ;; *) continue;; esac; fi
  log="$GATE_LOGS/$name.log"
  start=$(date +%s)
  # Each stage runs in this process group; the parent kills the group on a signal.
  bash -c "$cmd" >"$log" 2>&1 </dev/null
  rc=$?
  secs=$(( $(date +%s) - start ))
  if [ "$rc" -eq 0 ]; then verdict=PASS; else verdict=FAIL; failed=1; fi
  printf '%s\t%s\t%s\t%s\n' "$name" "$verdict" "$secs" "$log" >>"$GATE_RESULTS"
  printf '%-18s %s  %ss\n' "$name" "$verdict" "$secs"
  if [ "$rc" -ne 0 ]; then
    echo "  ---- last 25 lines of $name (exit $rc) ----"
    strip <"$log" | tail -n 25 | sed 's/^/  | /'
    [ "$name" = install ] && { echo "install failed; stopping"; exit 1; }
  fi
done <"$GATE_STAGES_FILE"
exit "$failed"
