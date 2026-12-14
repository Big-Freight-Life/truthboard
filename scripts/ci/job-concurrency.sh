#!/usr/bin/env bash
# (JOB1) CI only, after e2e and before `local-convex.sh stop`: check on the real local backend that many concurrent
# ticks run a job once per period. convex-test runs mutations one at a time; only a real backend exercises Convex's
# optimistic concurrency control on the claim. Opts the local deployment into the TEST-ONLY smoke job
# (convex/authz/jobsSmoke.ts; it refuses unless TRUTHBOARD_JOB_SMOKE=1 on a loopback deployment with no real issuer).
set -euo pipefail
cd "$(dirname "$0")/../.."
grep -q '^CONVEX_DEPLOYMENT=anonymous' .env.local 2>/dev/null || { echo "no local anonymous Convex deployment; run local-convex.sh start first" >&2; exit 2; }
export CONVEX_AGENT_MODE=anonymous
npx convex env set TRUTHBOARD_JOB_SMOKE 1 >/dev/null
ticks=20
steps=3   # SMOKE_STEPS in convex/authz/jobsSmoke.ts
result="$(npx convex run authz/jobsSmoke:burst "{\"ticks\": $ticks}")"
echo "burst: $result"
node scripts/ci/check-job-burst.mjs "$result" "$ticks" "$steps"
