// Decides whether CI passed on exactly one commit: the `verify` job of the `ci` workflow (.github/workflows/ci.yml), run
// by GitHub Actions. Usage: node ci-check.mjs <sha> <check-runs.json> <workflow-runs.json>
//   check-runs.json:    gh api repos/O/R/commits/<sha>/check-runs?... --paginate --slurp   (array of pages)
//   workflow-runs.json: gh api repos/O/R/actions/runs?head_sha=<sha>... --paginate --slurp  (array of pages)
// A check run counts only if it is named `verify`, is for <sha>, was created by the GitHub Actions app, and belongs to a
// check suite that a `ci.yml` workflow run on <sha> owns (another workflow with a `verify` job does not count). Of those,
// the newest (started_at, then id) decides: it must be completed with conclusion success, so a re-run that failed after
// an earlier success refuses. Prints "success" and exits 0, or prints the reason and exits 1 (2 on unusable input).
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const JOB = 'verify';
export const WORKFLOW_PATH = '.github/workflows/ci.yml';
export const APP = 'github-actions';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function pagesOf(pages, key) {
  if (!Array.isArray(pages)) throw new Error(`${key}: expected an array of pages`);
  const out = [];
  for (const p of pages) {
    if (!isObj(p) || !Array.isArray(p[key])) throw new Error(`${key}: a page has no ${key} array`);
    out.push(...p[key]);
  }
  return out;
}

const startedAt = (r) => { const t = Date.parse(r.started_at); return Number.isFinite(t) ? t : Infinity; };   // unknown start = newest (fail closed)

export function ciVerdict(sha, checkPages, workflowPages) {
  const suites = new Set(pagesOf(workflowPages, 'workflow_runs')
    .filter((w) => isObj(w) && w.path === WORKFLOW_PATH && w.head_sha === sha && Number.isInteger(w.check_suite_id))
    .map((w) => w.check_suite_id));
  const runs = pagesOf(checkPages, 'check_runs').filter((r) => isObj(r) && r.name === JOB && r.head_sha === sha
    && r.app?.slug === APP && suites.has(r.check_suite?.id));
  if (runs.length === 0) return 'missing';
  const newer = (r, a) => (startedAt(r) !== startedAt(a) ? startedAt(r) > startedAt(a) : Number(r.id) > Number(a.id));
  const latest = runs.reduce((a, r) => (newer(r, a) ? r : a));
  if (latest.status !== 'completed') return `latest run ${latest.id} is ${latest.status}`;
  return latest.conclusion === 'success' ? 'success' : `latest run ${latest.id} concluded ${latest.conclusion}`;
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const [sha, checks, workflows] = process.argv.slice(2);
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) { console.log('ci-check: need a full 40-char sha'); process.exit(2); }
  let verdict;
  try { verdict = ciVerdict(sha, JSON.parse(readFileSync(checks, 'utf8')), JSON.parse(readFileSync(workflows, 'utf8'))); }
  catch (e) { console.log(`unreadable API response (${e.message})`); process.exit(2); }
  console.log(verdict);
  process.exit(verdict === 'success' ? 0 : 1);
}
