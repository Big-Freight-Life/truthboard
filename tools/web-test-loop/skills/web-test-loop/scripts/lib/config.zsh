# Shared setup for web-test-loop scripts. Source it; do not run it.
#
# Finds the consuming project (the git checkout of the current directory — this
# plugin lives outside it), loads .web-test-loop.conf from its root, applies
# defaults, and lets the environment override any WTL_* value so a parallel agent
# can pick its own port and log directory.

REPO="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "web-test-loop: not inside a git repository — run this from your project checkout." >&2
  exit 2
}

CONFIG="${WTL_CONFIG:-$REPO/.web-test-loop.conf}"
if [[ ! -f "$CONFIG" ]]; then
  cat >&2 <<EOF
web-test-loop: no config file found at $CONFIG

Create .web-test-loop.conf at your project root. Minimal example:

  WTL_PORT=3217
  WTL_SERVE_CMD='npx next dev -p \$WTL_PORT'

See .web-test-loop.conf.example in the web-test-loop plugin for every option.
EOF
  exit 2
fi

# The environment beats the config file.
typeset -A _wtl_env
for _v in ${(k)parameters[(I)WTL_*]}; do _wtl_env[$_v]="${(P)_v}"; done
source "$CONFIG"
for _v in ${(k)_wtl_env}; do typeset -g "$_v"="${_wtl_env[$_v]}"; done

: "${WTL_PORT:?WTL_PORT must be set in $CONFIG}"
: "${WTL_SERVE_CMD:=npx next dev -p \$WTL_PORT}"
: "${WTL_READY_PATH:=/}"
: "${WTL_READY_TIMEOUT:=180}"
: "${WTL_E2E_CMD:=npx playwright test}"
: "${WTL_UNIT_CMD:=npx vitest run}"
: "${WTL_UNIT_RELATED_CMD:=npx vitest related --run}"
: "${WTL_LINT_CMD:=npm run -s lint}"
: "${WTL_TYPECHECK_CMD:=npx tsc --noEmit}"
: "${WTL_BUILD_CMD:=npm run -s build}"
: "${WTL_BASE_BRANCH:=main}"
: "${WTL_LOG_DIR:=/tmp/web-test-loop/$(basename "$REPO")-$WTL_PORT}"
(( ${+WTL_SERVE_ENV} )) || typeset -ga WTL_SERVE_ENV=()
(( ${+WTL_CLEAN_PATHS} )) || typeset -ga WTL_CLEAN_PATHS=()

mkdir -p "$WTL_LOG_DIR"
PID_FILE="$WTL_LOG_DIR/server.pid"
SERVER_LOG="$WTL_LOG_DIR/server.log"
BASE_URL="http://localhost:$WTL_PORT"

# Paths that a dev server or test run rewrites and that must not be committed.
# git restores them only when they are tracked and modified.
wtl_restore_generated() {
  local p
  for p in "${WTL_CLEAN_PATHS[@]}"; do
    [[ -e "$REPO/$p" ]] || continue
    if git -C "$REPO" ls-files --error-unmatch -- "$p" >/dev/null 2>&1; then
      git -C "$REPO" diff --quiet -- "$p" || git -C "$REPO" checkout -q -- "$p"
    else
      rm -rf "${REPO:?}/$p"
    fi
  done
}

wtl_server_pid() {
  [[ -f "$PID_FILE" ]] || return 1
  local pid="$(<"$PID_FILE")"
  kill -0 "$pid" 2>/dev/null && { print -r -- "$pid"; return 0; }
  rm -f "$PID_FILE"
  return 1
}

wtl_port_busy() { lsof -nP -iTCP:"$WTL_PORT" -sTCP:LISTEN >/dev/null 2>&1; }

wtl_ready() { curl -s -o /dev/null --max-time 60 "$BASE_URL$WTL_READY_PATH"; }

# Runs a configured command line (which may contain &&, pipes or quotes) with any
# extra arguments appended, in the project root.
wtl_run() {
  local line="$1"; shift
  (cd "$REPO" && zsh -c "$line \"\$@\"" wtl "$@")
}
