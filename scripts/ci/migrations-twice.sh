#!/usr/bin/env bash
# (SC1) CI only, after e2e and before `local-convex.sh stop`: run every registered migration twice against the seeded
# local deployment that `local-convex.sh start` created. No cloud project and no secrets.
#   1. dry run          (reports what would change, writes nothing)
#   2. real run         (applies it)
#   3. real run again   (every migration must be skipped: already done, nothing changed)
#   4. dry run again    (a fresh dry run must find nothing left to change: the migrations are idempotent)
# It fails if no migration ran or the first run changed nothing.
set -euo pipefail
cd "$(dirname "$0")/../.."
grep -q '^CONVEX_DEPLOYMENT=anonymous' .env.local 2>/dev/null || { echo "no local anonymous Convex deployment; run local-convex.sh start first" >&2; exit 2; }
export CONVEX_AGENT_MODE=anonymous
run_all() { npx convex run authz/migrations:runAll "{\"dryRun\": $1}"; }

# Non-vacuous: opt this local deployment into the TEST-ONLY smoke migration (convex/authz/migrationSmoke.ts; registered
# only with this flag on a loopback deployment with no real issuer), and give it rows to change: companies with no
# creation time (`createdAt`, optional since J1; every company has a required name key).
npx convex env set TRUTHBOARD_MIGRATION_SMOKE 1 >/dev/null
# Re-runnable on the same deployment: forget the smoke migration's records and delete the smoke companies first, so
# this run imports them afresh (never twice) and the first run changes them again.
echo "reset: $(npx convex run authz/migrations:resetSmoke '{}' | tr -d '\n ')"
dir="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/migration-smoke.XXXXXX")"; trap 'rm -rf "$dir"' EXIT
rows="$dir/companies.jsonl"
# The names and website match SMOKE_COMPANY_NAMES and SMOKE_WEBSITE in convex/authz/migrationSmoke.ts.
for name in "Smoke One" "Smoke Two" "Smoke Three"; do
  key="$(printf '%s' "$name" | tr '[:upper:]' '[:lower:]')"
  printf '{"name":"%s","nameKey":"%s","website":"https://smoke.example","domainVerified":false,"status":"unreviewed","revealQuota":0}\n' "$name" "$key"
done >"$rows"
npx convex import --table companies --append -y "$rows" >/dev/null

dry="$(run_all true)"; echo "dry run: $dry"
first="$(run_all false)"; echo "first run: $first"
second="$(run_all false)"; echo "second run: $second"
after="$(run_all true)"; echo "dry run after: $after"
node scripts/ci/check-migrations-twice.mjs "$dry" "$first" "$second" "$after"
