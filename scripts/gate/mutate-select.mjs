// Chooses which mutation sweeps a PR needs, from the changed files on stdin (NUL-separated repo-relative paths, as `git diff -z` prints them).
// Prints "all", "none", or a comma list of areas: core, authz, candidate, documents. Lives in the gate code (origin/main),
// so a PR cannot narrow its own sweep. Anything this table does not recognise falls back to "all": unknown never means skip.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Changing any of these can change what every sweep means: run everything.
const FULL = [/^packages\/core\/scripts\/mutate\.py$/, /^package(-lock)?\.json$/, /^\.nvmrc$/, /^scripts\/gate\//, /^convex\/vitest\.config\./, /(^|\/)vitest[^/]*\.(m?[jt]s)$/, /(^|\/)tsconfig[^/]*\.json$/, /^packages\/[^/]+\/package\.json$/];
// Cannot affect any mutation target's tests.
const NONE = [/^apps\/web\//, /^docs\//, /^prototype\//, /^tools\//, /^\.github\//, /^scripts\//, /\.md$/, /^\.gitignore$/, /^AGENTS\.md$/];

export function select(files) {
  const areas = new Set();
  for (const f of files) {
    if (f === '') continue;
    if (/[\n\r]/.test(f)) return 'all';   // a path with a line break could hide a second path from a line-based reader
    if (FULL.some((r) => r.test(f))) return 'all';
    if (f.startsWith('packages/core/')) areas.add('core');
    else if (f.startsWith('packages/documents/')) areas.add('documents');
    else if (f.startsWith('convex/authz/')) areas.add('authz');
    else if (f.startsWith('convex/candidate/')) areas.add('candidate');
    else if (f.startsWith('convex/') || f.startsWith('packages/')) { areas.add('core'); areas.add('authz'); areas.add('candidate'); }   // shared backend or package code any suite may import
    else if (NONE.some((r) => r.test(f))) continue;
    else return 'all';
  }
  return areas.size ? [...areas].sort().join(',') : 'none';
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) console.log(select(readFileSync(0, 'utf8').split('\0')));
