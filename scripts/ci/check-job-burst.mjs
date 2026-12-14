// (JOB1) Checks the result of scripts/ci/job-concurrency.sh. Exported for its test.
import { pathToFileURL } from 'node:url';

/** Returns the problems found; an empty list means the runner ran the job once per period under concurrent ticks. */
export function checkJobBurst(result, ticks, steps) {
  const problems = [];
  if (!result || typeof result !== 'object' || !Array.isArray(result.runs)) return ['not a burst result'];
  const { ran, skipped, failed, runs } = result;
  if (ran + skipped + failed !== ticks) problems.push(`counts do not add up to ${ticks} ticks: ${ran} ran, ${skipped} skipped, ${failed} failed`);
  // Normally one period; two only if the burst straddled an hour.
  if (runs.length < 1 || runs.length > 2) problems.push(`expected 1 run record (2 across an hour), found ${runs.length}`);
  if (ran !== runs.length) problems.push(`${ran} ticks ran the job, but there are ${runs.length} run records: a period ran more than once`);
  if (new Set(runs.map((r) => r.key)).size !== runs.length) problems.push('two run records for one period');
  for (const r of runs) {
    if (r.status !== 'done' || r.attempts !== 1) problems.push(`${r.key}: status ${r.status}, attempt ${r.attempts}`);
    if (r.steps !== steps || r.changed !== steps) problems.push(`${r.key}: ${r.steps} steps and ${r.changed} changes, expected ${steps} (acted twice?)`);
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [text, ticks, steps] = process.argv.slice(2);
  const result = JSON.parse(text);
  const problems = checkJobBurst(result, Number(ticks), Number(steps));
  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log(`the job ran once per period under ${ticks} concurrent ticks (${result.skipped} skipped, ${result.failed} gave up)`);
}
