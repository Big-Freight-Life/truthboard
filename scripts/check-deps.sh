#!/usr/bin/env bash
set -euo pipefail
echo "== runtime versions"
expected_node="v$(cat .nvmrc)"
[ "$(node -v)" = "$expected_node" ] || { echo "node $(node -v) != $expected_node" >&2; exit 1; }
expected_npm="$(node -p "require('./package.json').engines.npm")"
[ "$(npm -v)" = "$expected_npm" ] || { echo "npm $(npm -v) != $expected_npm" >&2; exit 1; }
echo "== npm audit (fails on high or critical)"
# Include every dependency type explicitly: NODE_ENV=production or an inherited omit setting would otherwise
# make npm skip development dependencies and report a clean audit. An include wins over an omit.
npm audit --audit-level=high --include=prod --include=dev --include=optional --include=peer
echo "== npm outdated (listed for action; an execution error fails the check)"
report="$(mktemp)"
trap 'rm -f "$report"' EXIT
rc=0
npm outdated --json >"$report" || rc=$?
# npm outdated exits 0 when nothing is outdated and 1 when something is (a valid report). Anything else
# is an error, and so is output that is not a JSON object or that carries an error.
if [ "$rc" -ne 0 ] && [ "$rc" -ne 1 ]; then
  echo "npm outdated failed with exit ${rc}" >&2
  exit 1
fi
# shellcheck disable=SC2016 # the JavaScript is deliberately single-quoted: the shell must not expand it
node -e '
const text = require("node:fs").readFileSync(process.argv[1], "utf8").trim();
const code = Number(process.argv[2]);
const report = text === "" ? {} : JSON.parse(text);
const isObject = report !== null && typeof report === "object" && !Array.isArray(report);
if (!isObject || "error" in report) process.exit(1);
const entries = Object.entries(report);
// Exit 0 means nothing is outdated, so there must be no entries; exit 1 means something is, so there must be at least one.
if ((code === 0) !== (entries.length === 0)) process.exit(1);
// npm emits an array of objects when one dependency is outdated in several workspaces.
const rows = [];
const major = (version) => /^v?(\d+)(?:\.|$)/.exec(version)?.[1];
for (const [name, v] of entries) {
  const list = Array.isArray(v) ? v : [v];
  if (list.length === 0) process.exit(1);
  for (const row of list) {
    if (row === null || typeof row !== "object" || typeof row.current !== "string" || typeof row.wanted !== "string" || typeof row.latest !== "string") process.exit(1);
    // Do not recommend a major upgrade outside the pinned range. Still list
    // same-major updates and anything the declared range already permits.
    const pinnedInRange = row.current === row.wanted;
    const incompatibleMajor = major(row.current) !== major(row.latest);
    const detail = `${name} current=${row.current} wanted=${row.wanted} latest=${row.latest}`;
    rows.push(pinnedInRange && incompatibleMajor ? `info: ${detail} (major update outside current pin)` : detail);
  }
}
for (const line of rows) console.log(line);
' "$report" "$rc" || { echo "npm outdated did not produce a valid report" >&2; exit 1; }
