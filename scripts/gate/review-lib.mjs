// Pure helpers for the review/verify step. Subcommands (for review-run.sh):
//   node review-lib.mjs parse-findings <agent-output-file>   -> prints {"findings":[...]} or exits 1
//   node review-lib.mjs parse-verdict  <agent-output-file>   -> prints {"verdict","reason"} or exits 1
//   node review-lib.mjs comment <input.json>                 -> prints the verdict comment (markdown)
// Everything an agent writes is untrusted text: it is validated here and escaped before it reaches a PR comment.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SEVERITIES = ['critical', 'important', 'minor'];
export const MARKER_PREFIX = 'truthboard-gate-verdict';
const MAX_TEXT = 1500;

// The whole output must be the JSON object, optionally wrapped in exactly one code fence with nothing else around it.
// Text outside the fence could contradict what is inside it, so it is refused rather than ignored.
export function extractJson(text) {
  const t = String(text).trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const m = /^```(?:json)?[ \t]*\n([\s\S]*?)\n```$/.exec(t);
  if (!m) throw new Error('agent output is not a single JSON object');
  return JSON.parse(m[1]);
}

const str = (v, what) => {
  if (typeof v !== 'string' || v.trim() === '') throw new Error(`${what} must be a non-empty string`);
  return v.trim().slice(0, MAX_TEXT);
};

export function parseFindings(text) {
  const raw = extractJson(text);
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.findings)) throw new Error('expected {"findings":[...]}');
  return raw.findings.map((f, i) => {
    const where = `finding ${i + 1}`;
    if (!f || typeof f !== 'object') throw new Error(`${where} is not an object`);
    if (!SEVERITIES.includes(f.severity)) throw new Error(`${where}: severity must be one of ${SEVERITIES.join('|')}`);
    const file = str(f.file, `${where}: file`);
    if (file.startsWith('/') || file.split('/').includes('..') || file.length > 300) throw new Error(`${where}: file must be a repo-relative path`);
    if (!Number.isInteger(f.line) || f.line < 1) throw new Error(`${where}: line must be a positive integer`);
    return { severity: f.severity, file, line: f.line, claim: str(f.claim, `${where}: claim`), failure_scenario: str(f.failure_scenario, `${where}: failure_scenario`) };
  });
}

export function parseVerdict(text) {
  const raw = extractJson(text);
  if (!raw || (raw.verdict !== 'confirmed' && raw.verdict !== 'dismissed')) throw new Error('verdict must be "confirmed" or "dismissed"');
  return { verdict: raw.verdict, reason: str(raw.reason, 'reason') };
}

// Agent text goes into a PR comment: no @mentions that notify people, no raw HTML or comment markers, one line each.
export function clean(s) {
  return String(s)
    .replace(/\s*\n\s*/g, ' ')
    .replace(/[\\`*_~[\]()!#|<>]/g, (c) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : `\\${c}`))
    .replace(/@/g, '@\u200b')
    .replace(/:\/\//g, ':&#8203;//').replace(/www\./gi, 'www&#8203;.');
}

export function marker(sha) { return `<!-- ${MARKER_PREFIX} sha=${sha} -->`; }
// merge-run.sh reads this line: the newest verdict comment of the merging account for the head must say result=clean.
export const resultLine = (blocking) => `<!-- result=${blocking ? 'blocking' : 'clean'} -->`;

// Prints "clean" if the newest comment by `login` that starts with the head's marker is a clean verdict; exit 1 otherwise.
export function latestVerdict(pages, login, sha) {
  const hits = pages.flat().filter((c) => c?.user?.login === login && typeof c.body === 'string' && c.body.startsWith(`${marker(sha)}\n`));
  const last = hits.reduce((a, c) => (a === undefined || Number(c.id) > Number(a.id) ? c : a), undefined);   // newest = highest comment id, whatever order the API returned
  if (!last) return 'missing';
  return last.body.split('\n')[1] === resultLine(false) ? 'clean' : 'blocking';
}

const findingLine = (f, extra = '') => `- **${f.severity}** \`${clean(f.file)}:${f.line}\` — ${clean(f.claim)}\n  - failure scenario: ${clean(f.failure_scenario)}${extra}`;

// input: { sha, pr, statuses:[{context,state}], stages:[{name,state,secs}]|null, ratchet:{state,note}|null,
//          reviewFailed:string|null, confirmed:[f+reason], unverified:[f+reason], dismissed:[f+reason], minor:[f] }
export function renderComment(i) {
  const blocking = Boolean(i.reviewFailed) || i.confirmed.length > 0 || i.unverified.length > 0;
  const out = [marker(i.sha), resultLine(blocking), `## Gate verdict for \`${i.sha.slice(0, 12)}\` (PR #${i.pr})`, ''];
  out.push(blocking ? '**Review result: BLOCKING** — the `gate:blocking` label is set; this head cannot be merged until a new head is reviewed clean.'
    : '**Review result: no blocking findings** — the `gate:blocking` label is cleared. A person still decides whether to merge.', '');
  out.push('### Gate statuses on this head', '');
  const want = ['gate/mac', 'gate/local'];   // CI (the cloud half) is a check run that GitHub shows on the PR itself
  for (const c of want) {
    const rows = i.statuses.filter((s) => s.context === c);
    out.push(`- \`${c}\`: ${rows.length ? rows.map((r) => r.state).join(', ') : 'not posted'}`);
  }
  out.push('', '### Local gate stages', '');
  if (i.stages && i.stages.length) {
    out.push('| stage | result | time |', '| --- | --- | --- |', ...i.stages.map((s) => `| ${clean(s.name)} | ${s.state} | ${s.secs}s |`));
    out.push('', i.ratchet ? `Skip ratchet: **${i.ratchet.state}** — ${clean(i.ratchet.note)}` : 'Skip ratchet: no record.');
  } else out.push('No local stage record found for this head on the reviewing machine.');
  out.push('', '### Review', '');
  if (i.reviewFailed) out.push(`The review did not complete (${clean(i.reviewFailed)}). Treated as blocking.`, '');
  const section = (title, list, fn) => { out.push(`**${title} (${list.length})**`, ''); if (list.length) out.push(...list.map(fn)); else out.push('none'); out.push(''); };
  section('Confirmed critical/important findings, blocking', i.confirmed, (f) => findingLine(f, `\n  - verifier: ${clean(f.reason)}`));
  section('Unverified critical/important findings, treated as blocking', i.unverified, (f) => findingLine(f, `\n  - ${clean(f.reason)}`));
  section('Dismissed by the verifier', i.dismissed, (f) => findingLine(f, `\n  - dismissed because: ${clean(f.reason)}`));
  section('Minor findings, not blocking and not verified', i.minor, (f) => findingLine(f));
  out.push('_Reviewer and verifier are separate model runs; their output is evidence for a person, not a decision._');
  return out.join('\n');
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const [cmd, file] = process.argv.slice(2);
  try {
    const text = readFileSync(file, 'utf8');
    if (cmd === 'parse-findings') console.log(JSON.stringify({ findings: parseFindings(text) }));
    else if (cmd === 'parse-verdict') console.log(JSON.stringify(parseVerdict(text)));
    else if (cmd === 'verdict-for') {   // verdict-for <comments-json-file> <login> <sha>
      const v = latestVerdict(JSON.parse(text), process.argv[4], process.argv[5]); console.log(v); process.exit(v === 'clean' ? 0 : 1);
    } else if (cmd === 'comment') console.log(renderComment(JSON.parse(text)));
    else { console.error('usage: review-lib.mjs parse-findings|parse-verdict|comment <file>'); process.exit(2); }
  } catch (e) { console.error(`review-lib: ${e.message}`); process.exit(1); }
}
