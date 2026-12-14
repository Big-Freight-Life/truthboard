#!/usr/bin/env bash
# (SC1) CI only, after e2e and before `local-convex.sh stop`: run every registered migration twice against the seeded
# local deployment that `local-convex.sh start` created. No cloud project and no secrets.
#   1. dry run          (reports what would change, writes nothing)
#   2. real run         (applies it)
#   3. real run again   (every migration must be skipped: already done, nothing changed)
#   4. dry run again    (a fresh dry run must find nothing left to change: the migrations are idempotent)
set -euo pipefail
cd "$(dirname "$0")/../.."
grep -q '^CONVEX_DEPLOYMENT=anonymous' .env.local 2>/dev/null || { echo "no local anonymous Convex deployment; run local-convex.sh start first" >&2; exit 2; }
export CONVEX_AGENT_MODE=anonymous
run_all() { npx convex run authz/migrations:runAll "{\"dryRun\": $1}"; }

dry="$(run_all true)"; echo "dry run: $dry"
first="$(run_all false)"; echo "first run: $first"
second="$(run_all false)"; echo "second run: $second"
after="$(run_all true)"; echo "dry run after: $after"
node scripts/ci/check-migrations-twice.mjs "$dry" "$first" "$second" "$after"
