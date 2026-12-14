// (SC1) Checks the four results of scripts/ci/migrations-twice.sh. Exported for its test.
import { pathToFileURL } from 'node:url';

/** Returns the problems found; an empty list means the migrations ran twice cleanly. */
export function checkTwice(dry, first, second, after) {
  const problems = [];
  const runs = { dry, first, second, after };
  for (const [name, value] of Object.entries(runs)) {
    if (!Array.isArray(value)) problems.push(`${name}: not a list of results`);
  }
  if (problems.length) return problems;
  // Non-vacuous: at least one migration ran, and the first run changed something (the local smoke migration does).
  if (first.length === 0) problems.push('no migration ran: the local deployment should register the smoke migration');
  else if (first.reduce((sum, r) => sum + r.changed, 0) === 0) problems.push('the first run changed nothing, so running it twice proves nothing');
  const ids = (list) => list.map((r) => r.migrationId).join(',');
  for (const [name, value] of Object.entries(runs)) {
    if (ids(value) !== ids(first)) problems.push(`${name}: ran different migrations than the first run`);
  }
  // A migration may be skipped on the first run only when an earlier run of this script on the same deployment already
  // finished it (IN1's default mode: the smoke reset forgets only the smoke migration), and then nothing is left to do.
  for (const [index, r] of first.entries()) {
    if (r.skipped && dry[index]?.changed !== 0) problems.push(`first run: ${r.migrationId} was skipped with work left to do`);
  }
  for (const [index, r] of dry.entries()) {
    if (first[index] && r.changed !== first[index].changed) problems.push(`dry run: ${r.migrationId} predicted ${r.changed} changes, the run made ${first[index].changed}`);
  }
  for (const r of second) if (!r.skipped || r.changed !== 0) problems.push(`second run: ${r.migrationId} ran again or changed ${r.changed} rows`);
  for (const r of after) if (r.skipped || r.changed !== 0) problems.push(`dry run after: ${r.migrationId} would still change ${r.changed} rows (not idempotent)`);
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const parsed = process.argv.slice(2, 6).map((text) => JSON.parse(text));
  const problems = checkTwice(...parsed);
  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log(`migrations ran twice cleanly (${parsed[0].length} registered)`);
}
