#!/bin/zsh
# The fast test loop for a Next.js web project.
#
#   loop.sh serve [--restart]   start (or reuse) one warm dev server on $WTL_PORT
#   loop.sh stop                stop this checkout's warm server
#   loop.sh status              is the server up, and where are the logs
#   loop.sh e2e <spec|args…>    Playwright, only the specs you name, against the warm server
#   loop.sh unit [file…]        unit tests related to the given files (default: files
#                               changed against $WTL_BASE_BRANCH, including uncommitted)
#   loop.sh check               lint + typecheck
#   loop.sh build               production build (catches build-only errors)
#   loop.sh full                everything, once per batch: check, all unit tests,
#                               build, all e2e
#
# The warm server is the point: a dev server compiles each page on first visit,
# so starting a fresh one per test run pays that cost every time. One server per
# checkout and port, kept running, makes the second and later runs fast.
# Playwright must be configured to reuse an existing server on that port
# (webServer.reuseExistingServer: true outside CI).
set -uo pipefail
HERE="${0:A:h}"
source "$HERE/lib/config.zsh"

cmd="${1:-help}"
(( $# )) && shift

serve() {
  local restart=0
  [[ "${1:-}" == "--restart" ]] && restart=1
  if (( restart )); then stop_server; fi
  if wtl_server_pid >/dev/null; then
    wtl_ready && { echo "server: warm at $BASE_URL (pid $(wtl_server_pid))"; return 0; }
  elif wtl_port_busy; then
    echo "web-test-loop: port $WTL_PORT is in use by a process this checkout did not start." >&2
    echo "  Use it only if it runs THIS checkout with the right env; otherwise set WTL_PORT=<free port>." >&2
    lsof -nP -iTCP:"$WTL_PORT" -sTCP:LISTEN >&2
    return 3
  else
    local expanded="${(e)WTL_SERVE_CMD}"
    : >"$SERVER_LOG"
    # setsid makes the server its own process-group leader (pgid == pid), so
    # stop can end the whole tree. perl ships with macOS; util-linux setsid elsewhere.
    (
      cd "$REPO" || exit 1
      env "${WTL_SERVE_ENV[@]}" PORT="$WTL_PORT" \
        perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die "exec: $!"' zsh -c "$expanded" \
        >>"$SERVER_LOG" 2>&1 </dev/null &
      print -r -- $! >"$PID_FILE"
    )
    echo "server: starting '$expanded' (log $SERVER_LOG)"
  fi
  local waited=0
  until wtl_ready; do
    if ! wtl_server_pid >/dev/null; then
      echo "web-test-loop: server exited during startup. Last log lines:" >&2
      tail -20 "$SERVER_LOG" >&2
      return 4
    fi
    (( waited += 2 ))
    if (( waited > WTL_READY_TIMEOUT )); then
      echo "web-test-loop: server not ready after ${WTL_READY_TIMEOUT}s; see $SERVER_LOG" >&2
      return 4
    fi
    sleep 2
  done
  echo "server: warm at $BASE_URL (pid $(wtl_server_pid))"
}

stop_server() {
  local pid
  if pid="$(wtl_server_pid)"; then
    # The server was started as its own process group; stop the whole group
    # (a dev server spawns workers that outlive a plain kill of the parent).
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
    local i
    for i in {1..20}; do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
    kill -KILL -- "-$pid" 2>/dev/null
    rm -f "$PID_FILE"
    echo "server: stopped (pid $pid)"
  else
    echo "server: not running"
  fi
  wtl_restore_generated
}

changed_files() {
  {
    git -C "$REPO" diff --name-only "$WTL_BASE_BRANCH"...HEAD 2>/dev/null
    git -C "$REPO" diff --name-only HEAD 2>/dev/null
    git -C "$REPO" ls-files --others --exclude-standard 2>/dev/null
  } | sort -u | while read -r f; do [[ -f "$REPO/$f" ]] && print -r -- "$f"; done
}

run_e2e() {
  serve || return $?
  echo "e2e: $WTL_E2E_CMD $*"
  (export "${WTL_SERVE_ENV[@]}" WTL_PORT="$WTL_PORT" WTL_BASE_URL="$BASE_URL"; wtl_run "$WTL_E2E_CMD" "$@")
  local rc=$?
  wtl_restore_generated
  return $rc
}

run_unit() {
  local -a files
  if (( $# )); then files=("$@"); else files=("${(@f)$(changed_files | grep -E '\.(ts|tsx|js|jsx|mjs)$')}"); fi
  files=(${files:#})
  if (( ${#files} == 0 )); then
    echo "unit: no changed source files; nothing related to run (use 'loop.sh full' for everything)"
    return 0
  fi
  echo "unit: related to ${#files} file(s)"
  wtl_run "$WTL_UNIT_RELATED_CMD" "${files[@]}"
}

run_check() {
  echo "lint: $WTL_LINT_CMD"; wtl_run "$WTL_LINT_CMD" || return $?
  echo "typecheck: $WTL_TYPECHECK_CMD"; wtl_run "$WTL_TYPECHECK_CMD"
}

run_build() {
  echo "build: $WTL_BUILD_CMD"; wtl_run "$WTL_BUILD_CMD"
  local rc=$?
  wtl_restore_generated
  return $rc
}

run_full() {
  local start=$SECONDS
  run_check || return $?
  echo "unit: $WTL_UNIT_CMD"; wtl_run "$WTL_UNIT_CMD" || return $?
  run_build || return $?
  # A clean server for the full run: local-preview data lives in server memory,
  # so a warm server carries over bookings from earlier focused runs.
  serve --restart || return $?
  run_e2e || return $?
  echo "full: passed in $(( SECONDS - start ))s"
}

case "$cmd" in
  serve) serve "$@" ;;
  stop) stop_server ;;
  status)
    if pid="$(wtl_server_pid)"; then echo "server: pid $pid at $BASE_URL"; else echo "server: not running"; fi
    echo "logs: $WTL_LOG_DIR"
    ;;
  e2e) run_e2e "$@" ;;
  unit) run_unit "$@" ;;
  check) run_check ;;
  build) run_build ;;
  full) run_full ;;
  changed) changed_files ;;
  help|-h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) echo "web-test-loop: unknown command '$cmd' (try: loop.sh help)" >&2; exit 2 ;;
esac
