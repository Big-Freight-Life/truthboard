#!/usr/bin/env bash
# (RL1) CI only, after e2e and before `local-convex.sh stop`: check that the token bucket holds under concurrency on the
# real local backend. Opts the local deployment into the TEST-ONLY concurrency functions (convex/authz/rateLimitSmoke.ts;
# they refuse unless TRUTHBOARD_RATE_LIMIT_SMOKE=1 on a loopback deployment with no real issuer), then fires many takes
# from one bucket at once, each its own transaction. Exactly the capacity must be granted, and one more take refused.
set -euo pipefail
cd "$(dirname "$0")/../.."
grep -q '^CONVEX_DEPLOYMENT=anonymous' .env.local 2>/dev/null || { echo "no local anonymous Convex deployment; run local-convex.sh start first" >&2; exit 2; }
export CONVEX_AGENT_MODE=anonymous
npx convex env set TRUTHBOARD_RATE_LIMIT_SMOKE 1 >/dev/null
capacity=10
attempts=40
result="$(npx convex run authz/rateLimitSmoke:burst "{\"subject\": \"ci-$(date +%s)-$RANDOM\", \"capacity\": $capacity, \"attempts\": $attempts}")"
echo "burst: $result"
node scripts/ci/check-rate-limit-burst.mjs "$result" "$capacity" "$attempts"
