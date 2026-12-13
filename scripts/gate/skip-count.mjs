// Counts skipped tests in test-runner logs (vitest, node --test, Playwright). Prints the total.
// Usage: node skip-count.mjs <log>...   A missing log is an error: a ratchet must not pass on absent data.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ansi = /\u001b\[[0-9;]*m/g;
export function countSkips(text) {
  let total = 0;
  for (const raw of text.replace(ansi, '').split('\n')) {
    const line = raw.trim();
    let m;
    if ((m = /^Tests\s+.*?(\d+) skipped/.exec(line))) total += Number(m[1]);          // vitest
    else if ((m = /^(?:#|ℹ) skipped (\d+)$/.exec(line))) total += Number(m[1]);         // node --test (tap / spec)
    else if ((m = /^(\d+) skipped$/.exec(line))) total += Number(m[1]);                 // playwright
  }
  return total;
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const files = process.argv.slice(2);
  if (files.length === 0) { console.error('usage: skip-count.mjs <log>...'); process.exit(2); }
  let total = 0;
  for (const f of files) {
    let text;
    try { text = readFileSync(f, 'utf8'); } catch { console.error(`missing log: ${f}`); process.exit(2); }
    total += countSkips(text);
  }
  console.log(total);
}
