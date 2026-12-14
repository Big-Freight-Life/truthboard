// (RL1) Checks the result of scripts/ci/rate-limit-concurrency.sh. Exported for its test.
import { pathToFileURL } from 'node:url';

/** Returns the problems found; an empty list means the bucket held under concurrency. */
export function checkBurst(result, capacity, attempts) {
  if (typeof result !== 'object' || result === null) return ['the burst returned no result'];
  const { granted, refused, failed, afterwards } = result;
  if (![granted, refused, failed].every((n) => Number.isInteger(n) && n >= 0)) return ['the burst returned malformed counts'];
  const problems = [];
  if (granted > capacity) problems.push(`overspent: ${granted} takes granted from a bucket of ${capacity}`);
  if (granted < capacity) problems.push(`only ${granted} of ${capacity} takes granted (${failed} failed): the check proves nothing`);
  if (granted + refused + failed !== attempts) problems.push(`counts add up to ${granted + refused + failed}, not ${attempts}`);
  if (afterwards !== false) problems.push('a take after the burst was granted: the bucket was not empty');
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [json, capacity, attempts] = process.argv.slice(2);
  const problems = checkBurst(JSON.parse(json), Number(capacity), Number(attempts));
  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
  console.log(`the rate limit held under concurrency (${capacity} of ${attempts} granted)`);
}
