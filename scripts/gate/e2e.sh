#!/usr/bin/env bash
# End-to-end stage. Runs in the PR worktree. Signed-in tests need a Convex backend, so when the project ships
# scripts/e2e-prepare.mjs this starts a FRESH anonymous local deployment (state lives in the worktree and is deleted
# with it), prepares it, runs Playwright, and stops it. Secrets are copied, never printed.
set -euo pipefail
: "${GATE_ROOT:?}"
logs="${GATE_LOGS:-$(mktemp -d)}"
convex_pid=""
# Servers run as background jobs under job control, so each leads its own process group and a whole tree (npx, the
# Convex backend binary it spawns, next) can be stopped together.
# set -e must not abort cleanup when a group is already gone.
stop_group() {
  local pid="$1"; [ -n "$pid" ] || return 0
  kill -TERM -- "-$pid" 2>/dev/null || true
  sleep 1
  kill -KILL -- "-$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  return 0
}
stop_convex() { stop_group "$convex_pid"; convex_pid=""; }
trap stop_convex EXIT
set -m

export WTL_PORT="${WTL_PORT:-3517}"
if lsof -iTCP:"$WTL_PORT" -sTCP:LISTEN >/dev/null 2>&1 || lsof -iTCP:"$((WTL_PORT + 1))" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "ports $WTL_PORT/$((WTL_PORT + 1)) are in use; free them or set WTL_PORT" >&2; exit 2
fi

if [ -f scripts/e2e-prepare.mjs ]; then
  [ -f apps/web/.env.local ] || { [ -f "$GATE_ROOT/apps/web/.env.local" ] && cp "$GATE_ROOT/apps/web/.env.local" apps/web/.env.local; } \
    || { echo "apps/web/.env.local (stand-in key) not found in $GATE_ROOT" >&2; exit 2; }
  rm -rf .convex .env.local
  export CONVEX_AGENT_MODE=anonymous
  # The first push creates the fresh deployment and then stops: the auth config needs CLERK_JWT_ISSUER_DOMAIN first.
  npx convex dev --once --typecheck=disable >"$logs/convex-create.log" 2>&1 || true
  grep -q '^CONVEX_DEPLOYMENT=' .env.local || { echo "could not create a local Convex deployment:"; tail -n 20 "$logs/convex-create.log"; exit 1; }
  npx convex env set CLERK_JWT_ISSUER_DOMAIN "" >/dev/null     # empty = no Clerk issuer
  node scripts/e2e-prepare.mjs
  npx convex dev --typecheck=disable --tail-logs disable >"$logs/convex-dev.log" 2>&1 &
  convex_pid=$!
  for _ in $(seq 1 120); do
    grep -q 'Convex functions ready' "$logs/convex-dev.log" 2>/dev/null && break
    kill -0 "$convex_pid" 2>/dev/null || { echo "convex dev exited early:"; tail -n 20 "$logs/convex-dev.log"; exit 1; }
    sleep 1
  done
  grep -q 'Convex functions ready' "$logs/convex-dev.log" || { echo "convex dev did not become ready:"; tail -n 20 "$logs/convex-dev.log"; exit 1; }
  url="$(sed -n 's/^CONVEX_URL=//p' .env.local)"
  # Point the web app at this deployment (the copied file names the developer's own).
  grep -v '^NEXT_PUBLIC_CONVEX_URL=' apps/web/.env.local >apps/web/.env.local.tmp || true
  printf 'NEXT_PUBLIC_CONVEX_URL=%s\n' "$url" >>apps/web/.env.local.tmp
  mv apps/web/.env.local.tmp apps/web/.env.local
fi

# Start the dev server ourselves and warm every route first: a cold Next compile inside a test's 30 s budget made a
# timeout lie. The port was checked free above, so Playwright can only reuse the server started here (same env as its config).
web_pid=""
stop_all() { stop_group "$web_pid"; web_pid=""; stop_convex; }
trap stop_all EXIT
TRUTHBOARD_LOCAL_ONLY=1 E2E_TEST_MODE=1 npm run dev --workspace @truthboard/web -- --hostname 127.0.0.1 --port "$WTL_PORT" >"$logs/web-dev.log" 2>&1 &
web_pid=$!
base="http://127.0.0.1:$WTL_PORT"
for _ in $(seq 1 120); do curl -s -o /dev/null --max-time 5 "$base/" && break; sleep 1; done
while IFS= read -r route; do
  curl -s -o /dev/null --max-time 120 "$base$route" || echo "warm-up: $route did not answer"
done < <(cd apps/web/app && find . \( -name page.tsx -o -name route.ts \) | sed -E 's#/(page\.tsx|route\.ts)$##; s#^\.##; s#/\([^/]*\)##g' | grep -v '\[' | sed 's#^$#/#' | sort -u)

TRUTHBOARD_LOCAL_ONLY=1 E2E_TEST_MODE=1 npm run test:e2e --workspace @truthboard/web -- --retries=0 --reporter=list --forbid-only
