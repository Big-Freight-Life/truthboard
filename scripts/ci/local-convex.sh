#!/usr/bin/env bash
# CI only: start or stop a FRESH anonymous local Convex deployment for the e2e step, the same way the local merge gate
# does (scripts/gate/e2e.sh). No cloud project, no secrets: the stand-in signing key is generated for this run, lives in
# the gitignored apps/web/.env.local, is never printed, and is deleted on stop with the deployment's state.
#   bash scripts/ci/local-convex.sh start   # create, prepare and run the deployment in the background
#   bash scripts/ci/local-convex.sh stop    # stop it and remove what start wrote (safe to run when start failed)
# Pin the backend with CONVEX_LOCAL_BACKEND_VERSION (a release of get-convex/convex-backend, e.g. precompiled-...).
set -euo pipefail
cd "$(dirname "$0")/../.."
state="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/truthboard-local-convex"
version_args=()
[ -n "${CONVEX_LOCAL_BACKEND_VERSION:-}" ] && version_args=(--local-backend-version "$CONVEX_LOCAL_BACKEND_VERSION")

stop() {
  if [ -f "$state/pid" ]; then
    pid="$(cat "$state/pid")"
    # The backend runs in its own session (setsid), so the whole tree (npx, node, the backend binary) stops together.
    kill -TERM -- "-$pid" 2>/dev/null || true
    for _ in $(seq 1 10); do kill -0 -- "-$pid" 2>/dev/null || break; sleep 1; done
    kill -KILL -- "-$pid" 2>/dev/null || true
    rm -f "$state/pid"
  fi
  rm -rf .convex .env.local apps/web/.env.local
  echo "local convex stopped"
}

fail() {
  echo "$1"; tail -n 40 "$2" 2>/dev/null || true
  stop >/dev/null; exit 1
}

start() {
  [ ! -e apps/web/.env.local ] || { echo "apps/web/.env.local already exists; CI expects a clean checkout" >&2; exit 2; }
  mkdir -p "$state"
  rm -rf .convex .env.local
  # The private key goes to apps/web/.env.local; the printed value is the PUBLIC JWKS (a data: URI) for the deployment.
  jwks="$(node scripts/gen-stand-in-key.mjs)"
  export CONVEX_AGENT_MODE=anonymous
  # The first push creates the deployment and may then stop: the auth config needs its env vars first.
  npx convex dev --once --typecheck=disable "${version_args[@]}" >"$state/create.log" 2>&1 || true
  grep -q '^CONVEX_DEPLOYMENT=' .env.local 2>/dev/null || fail "could not create a local Convex deployment:" "$state/create.log"
  npx convex env set CLERK_JWT_ISSUER_DOMAIN "" >/dev/null   # empty = no Clerk issuer
  npx convex env set TRUTHBOARD_STAND_IN_JWKS "$jwks" >/dev/null
  # Branches that ship it also opt the deployment into fixture seeding (it sets the same public key again).
  if [ -f scripts/e2e-prepare.mjs ]; then node scripts/e2e-prepare.mjs; fi
  setsid npx convex dev --typecheck=disable --tail-logs disable "${version_args[@]}" >"$state/dev.log" 2>&1 </dev/null &
  echo $! >"$state/pid"
  for _ in $(seq 1 180); do
    grep -q 'Convex functions ready' "$state/dev.log" && break
    kill -0 "$(cat "$state/pid")" 2>/dev/null || fail "convex dev exited early:" "$state/dev.log"
    sleep 1
  done
  grep -q 'Convex functions ready' "$state/dev.log" || fail "convex dev did not become ready:" "$state/dev.log"
  url="$(sed -n 's/^CONVEX_URL=//p' .env.local)"
  [ -n "$url" ] || fail "no CONVEX_URL in .env.local" "$state/dev.log"
  printf 'NEXT_PUBLIC_CONVEX_URL=%s\n' "$url" >>apps/web/.env.local
  echo "local convex ready at $url"
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  *) echo "usage: $0 start|stop" >&2; exit 2 ;;
esac
