// Tests for the review/verify step: review-lib.mjs units, and review-run.sh with a fake gh and a fake codex.
// eslint-disable-next-line boundary/no-direct-egress -- runs local scripts against a throwaway git repo; no network access
import { execFileSync, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseFindings, parseVerdict, renderComment, clean } from '../gate/review-lib.mjs';

const gateDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../gate');
const roots = [];
after(() => { for (const d of roots) rmSync(d, { recursive: true, force: true }); });

const F = { severity: 'critical', file: 'f', line: 1, claim: 'bad', failure_scenario: 'x -> y' };

describe('review-lib', () => {
  it('parses plain and fenced JSON, rejects the rest', () => {
    assert.equal(parseFindings(JSON.stringify({ findings: [F] })).length, 1);
    assert.equal(parseFindings('```json\n' + JSON.stringify({ findings: [F] }) + '\n```').length, 1);
    assert.deepEqual(parseFindings('{"findings":[]}'), []);
    assert.throws(() => parseFindings('looks fine to me'));
    assert.throws(() => parseFindings('```json\n{"findings":[]}\n```\n```json\n{"findings":[]}\n```'));
  });
  it('refuses text around the fence that could contradict the JSON inside it', () => {
    assert.throws(() => parseVerdict('The finding is real, confirmed.\n```json\n{"verdict":"dismissed","reason":"guarded"}\n```'));
    assert.throws(() => parseVerdict('```json\n{"verdict":"dismissed","reason":"guarded"}\n```\nActually confirmed.'));
    assert.equal(parseVerdict('```json\n{"verdict":"dismissed","reason":"guarded"}\n```').verdict, 'dismissed');
  });
  it('rejects malformed findings', () => {
    const bad = (o) => assert.throws(() => parseFindings(JSON.stringify({ findings: [{ ...F, ...o }] })));
    bad({ severity: 'high' }); bad({ file: '' }); bad({ file: '/etc/passwd' }); bad({ file: '../x' }); bad({ line: 0 });
    bad({ line: '3' }); bad({ claim: '' }); bad({ failure_scenario: undefined });
  });
  it('parses verdicts and refuses anything but confirmed or dismissed', () => {
    assert.equal(parseVerdict('{"verdict":"dismissed","reason":"guarded at f:3"}').verdict, 'dismissed');
    assert.throws(() => parseVerdict('{"verdict":"maybe","reason":"x"}'));
    assert.throws(() => parseVerdict('{"verdict":"confirmed","reason":""}'));
  });
  it('neutralises mentions, html and newlines in agent text', () => {
    const c = clean('hi @someone <!-- x --> a\nb | c');
    assert.ok(!/@someone/.test(c) && !c.includes('<') && !c.includes('\n'));
  });
  it('defuses markdown links, code spans, emphasis and bare urls in agent text', () => {
    const c = clean('[details](https://evil.example) `x` **bold** www.evil.example http://evil.example ![i](u)');
    assert.ok(!c.includes('](') && !/https?:\/\//.test(c) && !/\bwww\./.test(c), c);
    for (const ch of ['[', '`', '*']) assert.ok(!new RegExp(`(^|[^\\\\])\\${ch}`).test(c), `${ch} unescaped in ${c}`);
  });
  it('renders stages, statuses, findings and the marker for the head', () => {
    const sha = 'a'.repeat(40);
    const md = renderComment({ sha, pr: 7, statuses: [{ context: 'gate/local', state: 'success' }], stages: [{ name: 'unit', state: 'PASS', secs: '12' }, { name: 'e2e', state: 'FAIL', secs: '3' }], ratchet: { state: 'PASS', note: '1 skipped (baseline 1)' },
      reviewFailed: null, confirmed: [{ ...F, reason: 'traced' }], unverified: [], dismissed: [{ ...F, severity: 'important', reason: 'guarded' }], minor: [{ ...F, severity: 'minor' }] });
    assert.ok(md.startsWith(`<!-- truthboard-gate-verdict sha=${sha} -->`));
    for (const s of ['BLOCKING', '| unit | PASS | 12s |', '| e2e | FAIL | 3s |', '1 skipped \\(baseline 1\\)', '`gate/mac`: not posted', 'traced', 'dismissed because: guarded', 'Minor findings']) assert.ok(md.includes(s), s);
  });
});

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'reviewtest-')); roots.push(root);
  const origin = path.join(root, 'origin.git'); const work = path.join(root, 'clone'); const code = path.join(root, 'code');
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]); execFileSync('git', ['clone', '-q', origin, work], { stdio: 'ignore' });
  writeFileSync(path.join(work, 'f'), '1\n'); git(work, 'add', '.'); git(work, 'commit', '-qm', '1'); git(work, 'push', '-q', 'origin', 'HEAD:main');
  git(work, 'checkout', '-qb', 'pr'); writeFileSync(path.join(work, 'f'), '2\n'); git(work, 'commit', '-qam', '2');
  const sha = git(work, 'rev-parse', 'HEAD'); git(work, 'push', '-q', 'origin', 'HEAD:refs/pull/7/head'); git(work, 'checkout', '-q', 'main');
  cpSync(gateDir, code, { recursive: true });
  const bin = path.join(root, 'bin'); mkdirSync(bin);
  const state = path.join(root, 'state.json'); const log = path.join(root, 'calls.log'); const runs = path.join(root, 'runs');
  writeFileSync(state, JSON.stringify({ labels: [], comments: [], nextId: 100 }));
  // Fake gh: a small stateful GitHub (labels and comments), logs every call.
  writeFileSync(path.join(bin, 'gh'), `#!/usr/bin/env node
const fs = require('fs'); const a = process.argv.slice(2); const j = a.join(' ');
fs.appendFileSync(require('node:path').join(__dirname, '..', 'calls.log'), 'gh ' + j + '\\n');
const st = JSON.parse(fs.readFileSync(require('node:path').join(__dirname, '..', 'state.json'), 'utf8')); const save = () => fs.writeFileSync(require('node:path').join(__dirname, '..', 'state.json'), JSON.stringify(st));
const sha = process.env.FAKE_HEAD || ${JSON.stringify(sha)}; const e = process.env;
if (j.startsWith('repo view')) console.log('o/r');
else if (j.includes('baseRefName')) console.log((e.FAKE_STATE || 'OPEN') + ' ' + sha + ' ' + (e.FAKE_BASE || 'main'));
else if (j.includes('labels')) console.log(st.labels.join('\\n'));
else if (j.includes('headRefOid')) { const n = (st.headReads = (st.headReads || 0) + 1); save(); console.log(e.FAKE_MOVE_AT && n >= Number(e.FAKE_MOVE_AT) ? 'd'.repeat(40) : (e.FAKE_HEAD_AFTER && n >= 1 ? e.FAKE_HEAD_AFTER : (e.FAKE_HEAD_AFTER2 && n >= 2 ? e.FAKE_HEAD_AFTER2 : sha))); }
else if (j.startsWith('label create')) {}
else if (j.startsWith('pr edit')) { if (j.includes('--add-label')) st.labels = [...new Set([...st.labels, 'gate:blocking'])]; if (j.includes('--remove-label')) st.labels = st.labels.filter((l) => l !== 'gate:blocking'); save(); }
else if (j.startsWith('api user')) console.log('me');
else if (j.includes('/commits/')) console.log(JSON.stringify({ sha, statuses: [{ context: 'gate/local', state: 'success', url: 'https://api.github.com/repos/o/r/statuses/' + sha }] }));
else if (j.includes('/issues/comments/') && j.includes('PATCH')) { const id = Number(j.match(/comments\\/(\\d+)/)[1]); const c = st.comments.find((x) => x.id === id); c.body = fs.readFileSync(a.find((x) => x.startsWith('body=@')).slice(6), 'utf8'); save(); }
else if (j.includes('/issues/7/comments') && j.includes('--paginate')) console.log(JSON.stringify([st.comments]));
else if (j.includes('/issues/7/comments') && e.FAKE_COMMENT_FAIL) process.exit(1);
else if (j.includes('/issues/7/comments')) { st.comments.push({ id: st.nextId++, user: { login: 'me' }, body: fs.readFileSync(a.find((x) => x.startsWith('body=@')).slice(6), 'utf8') }); save(); }
else process.exit(1);
`);
  // Fake codex: the prompt's ROLE line picks the reply. REVIEW_OUT / VERIFY_OUT (a JSON array, one per call) come from the environment.
  writeFileSync(path.join(bin, 'codex'), `#!/usr/bin/env node
const fs = require('fs'); const a = process.argv.slice(2); const prompt = a[a.length - 1]; const out = a[a.indexOf('-o') + 1];
fs.appendFileSync(require('node:path').join(__dirname, '..', 'calls.log'), 'codex ' + (prompt.includes('ROLE: reviewer') ? 'reviewer' : 'verifier') + ' sandbox=' + a[a.indexOf('-s') + 1] + (prompt.includes('ROLE: verifier') ? ' sawFinding=' + prompt.includes('"claim"') : '') + '\\n');
const e = process.env;
if (e.CODEX_SLEEP) { const t = Date.now(); while (Date.now() - t < Number(e.CODEX_SLEEP) * 1000) { /* hang */ } }
if (prompt.includes('ROLE: reviewer')) { if (e.REVIEW_FAIL) process.exit(3); fs.writeFileSync(out, e.REVIEW_OUT || '{"findings":[]}'); }
else { const n = Number(fs.existsSync(${JSON.stringify(path.join(root, 'v.n'))}) ? fs.readFileSync(${JSON.stringify(path.join(root, 'v.n'))}, 'utf8') : 0); fs.writeFileSync(${JSON.stringify(path.join(root, 'v.n'))}, String(n + 1));
  const list = JSON.parse(e.VERIFY_OUT || '[]'); const v = list[n]; if (v === 'FAIL') process.exit(3); fs.writeFileSync(out, v); }
`);
  chmodSync(path.join(bin, 'gh'), 0o755); chmodSync(path.join(bin, 'codex'), 0o755);
  const st = () => JSON.parse(readFileSync(state, 'utf8'));
  return { work, code, bin, sha, runs, root, state: st, setState: (patch) => writeFileSync(state, JSON.stringify({ ...st(), ...patch })), calls: () => (existsSync(log) ? readFileSync(log, 'utf8') : '') };
}

function run(f, env = {}, entry = path.join(f.code, 'review-run.sh')) {
  return spawnSync('bash', [entry, '7'], { cwd: f.work, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}`, GATE_ROOT: f.work, GATE_CODE: f.code, GATE_RUNS_DIR: f.runs, ...env } });
}
const find = (o) => JSON.stringify({ findings: [{ ...F, ...o }] });
const V = (verdict, reason = 'because') => JSON.stringify({ verdict, reason });

describe('review-run.sh', () => {
  it('clean review: no label, one verdict comment for the head, exit 0', () => {
    const f = fixture(); const r = run(f);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.deepEqual(f.state().labels, []);
    assert.equal(f.state().comments.length, 1);
    assert.ok(f.state().comments[0].body.startsWith(`<!-- truthboard-gate-verdict sha=${f.sha} -->`));
    assert.match(f.calls(), /codex reviewer sandbox=read-only/);
    assert.ok(!/codex verifier/.test(f.calls()));
  });
  it('a confirmed critical finding sets gate:blocking and exits 1; the verifier runs separately and sees the finding', () => {
    const f = fixture(); const r = run(f, { REVIEW_OUT: find({}), VERIFY_OUT: JSON.stringify([V('confirmed', 'traced it')]) });
    assert.equal(r.status, 1, r.stderr + r.stdout);
    assert.deepEqual(f.state().labels, ['gate:blocking']);
    assert.match(f.calls(), /codex verifier sandbox=read-only sawFinding=true/);
    assert.match(f.state().comments[0].body, /traced it/);
  });
  it('a dismissed finding does not block and its reason is in the comment', () => {
    const f = fixture(); const r = run(f, { REVIEW_OUT: find({ severity: 'important' }), VERIFY_OUT: JSON.stringify([V('dismissed', 'guarded at f:3')]) });
    assert.equal(r.status, 0, r.stdout);
    assert.deepEqual(f.state().labels, []);
    assert.match(f.state().comments[0].body, /dismissed because: guarded at f:3/);
  });
  it('a verifier that fails or returns junk leaves the finding blocking', () => {
    for (const v of ['FAIL', 'no idea']) {
      const f = fixture(); const r = run(f, { REVIEW_OUT: find({}), VERIFY_OUT: JSON.stringify([v]) });
      assert.equal(r.status, 1, v);
      assert.deepEqual(f.state().labels, ['gate:blocking']);
      assert.match(f.state().comments[0].body, /Unverified critical\/important findings, treated as blocking \(1\)/);
    }
  });
  it('minor findings are listed, never verified, never blocking', () => {
    const f = fixture(); const r = run(f, { REVIEW_OUT: find({ severity: 'minor' }) });
    assert.equal(r.status, 0);
    assert.ok(!/codex verifier/.test(f.calls()));
    assert.match(f.state().comments[0].body, /Minor findings, not blocking and not verified \(1\)/);
  });
  it('a reviewer that fails or returns junk blocks (fails closed) and says so', () => {
    for (const env of [{ REVIEW_FAIL: '1' }, { REVIEW_OUT: 'all good!' }]) {
      const f = fixture(); const r = run(f, env);
      assert.equal(r.status, 1);
      assert.deepEqual(f.state().labels, ['gate:blocking']);
      assert.match(f.state().comments[0].body, /did not complete/);
    }
  });
  it('a reviewer or verifier that hangs is cut off by the timeout and blocks', () => {
    const f = fixture(); const r = run(f, { REVIEW_TIMEOUT: '1', CODEX_SLEEP: '20' });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.deepEqual(f.state().labels, ['gate:blocking']);
    const g = fixture(); run(g, { REVIEW_OUT: find({}), VERIFY_OUT: JSON.stringify([V('dismissed')]), REVIEW_TIMEOUT: '5' });   // sanity: normal run is not cut off
    assert.deepEqual(g.state().labels, []);
  });
  it('findings beyond the verification limit are unverified and block', () => {
    const f = fixture(); const two = JSON.stringify({ findings: [F, { ...F, line: 2 }] });
    const r = run(f, { REVIEW_OUT: two, VERIFY_OUT: JSON.stringify([V('dismissed'), V('dismissed')]), REVIEW_MAX_VERIFY: '1' });
    assert.equal(r.status, 1);
    assert.deepEqual(f.state().labels, ['gate:blocking']);
    assert.match(f.state().comments[0].body, /verification limit reached/);
  });
  it('fails closed when GitHub rejects the comment: the label is still set', () => {
    const f = fixture(); const r = run(f, { REVIEW_OUT: find({}), VERIFY_OUT: JSON.stringify([V('dismissed')]), FAKE_COMMENT_FAIL: '1' });
    assert.notEqual(r.status, 0);
    assert.deepEqual(f.state().labels, ['gate:blocking']);
  });
  it('a later clean review clears a label left by an earlier head', () => {
    const f = fixture(); f.setState({ labels: ['gate:blocking'] });
    assert.equal(run(f).status, 0);
    assert.deepEqual(f.state().labels, []);
  });
  it('re-running on the same head updates the one comment; a forged marker from another account is ignored', () => {
    const f = fixture(); const marker = `<!-- truthboard-gate-verdict sha=${f.sha} -->`;
    f.setState({ comments: [{ id: 5, user: { login: 'someone-else' }, body: `${marker}\nfake` }] });
    run(f); run(f);
    const mine = f.state().comments.filter((c) => c.user.login === 'me');
    assert.equal(mine.length, 1);
    assert.equal(f.state().comments.find((c) => c.id === 5).body, `${marker}\nfake`);
  });
  it('updates the newest of several same-account comments for the head', () => {
    const f = fixture(); const marker = `<!-- truthboard-gate-verdict sha=${f.sha} -->`;
    f.setState({ comments: [{ id: 5, user: { login: 'me' }, body: `${marker}\nold` }, { id: 6, user: { login: 'me' }, body: `${marker}\nnewer` }] });
    run(f);
    assert.equal(f.state().comments.find((c) => c.id === 5).body, `${marker}\nold`);
    assert.notEqual(f.state().comments.find((c) => c.id === 6).body, `${marker}\nnewer`);
  });
  it('does not touch the label or comments when the head moved during the review', () => {
    const f = fixture(); const r = run(f, { REVIEW_OUT: find({}), VERIFY_OUT: JSON.stringify([V('confirmed')]), FAKE_HEAD_AFTER: 'b'.repeat(40) });
    assert.equal(r.status, 1);
    assert.deepEqual(f.state().labels, []);
    assert.equal(f.state().comments.length, 0);
    assert.match(r.stdout, /head moved/);
  });
  it('restores gate:blocking if the head moves while the label is being cleared', () => {
    const f = fixture(); f.setState({ labels: ['gate:blocking'] });
    const r = run(f, { FAKE_HEAD_AFTER2: 'c'.repeat(40) });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.deepEqual(f.state().labels, ['gate:blocking']);
    assert.match(r.stderr, /gate:blocking kept for the new head/);
  });
  it('leaves the PR blocked if the head moves after the label read, or after the comment, even with no label before', () => {
    for (const at of ['2', '3']) {
      const f = fixture(); const r = run(f, { FAKE_MOVE_AT: at });
      assert.equal(r.status, 1, `move at read ${at}: ${r.stdout}${r.stderr}`);
      assert.deepEqual(f.state().labels, ['gate:blocking'], `move at read ${at}`);
    }
  });
  it('shows the stage record, ratchet and statuses from the local gate run', () => {
    const f = fixture(); const dir = path.join(f.runs, `pr7-${f.sha.slice(0, 12)}`); mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'results.tsv'), 'unit\tPASS\t41\tx\ne2e\tFAIL\t9\ty\n'); writeFileSync(path.join(dir, 'ratchet.txt'), 'PASS\t1 skipped (baseline 1)\n');
    run(f);
    const body = f.state().comments[0].body;
    for (const s of ['| unit | PASS | 41s |', '| e2e | FAIL | 9s |', '1 skipped \\(baseline 1\\)', '`gate/local`: success']) assert.ok(body.includes(s), s);
  });
  it('neutralises @mentions the agent writes', () => {
    const f = fixture(); run(f, { REVIEW_OUT: find({ severity: 'minor', claim: 'ping @someone now' }) });
    assert.ok(!/@someone/.test(f.state().comments[0].body));
  });
  it('refuses a PR that is not open or does not target main', () => {
    for (const env of [{ FAKE_STATE: 'MERGED' }, { FAKE_BASE: 'other' }]) {
      const f = fixture(); assert.equal(run(f, env).status, 2);
      assert.ok(!/codex/.test(f.calls()));
    }
  });
  it('scripts/review.sh runs the logic from origin/main, not the PR copy', () => {
    const f = fixture();
    execFileSync('git', ['-C', f.work, 'checkout', '-q', 'main']);
    mkdirSync(path.join(f.work, 'scripts'), { recursive: true }); cpSync(path.join(gateDir, '..', 'review.sh'), path.join(f.work, 'scripts/review.sh'));
    const env = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
    const git = (...a) => execFileSync('git', ['-C', f.work, ...a], { env: { ...process.env, ...env } });
    const r0 = spawnSync('bash', [path.join(f.work, 'scripts/review.sh'), '7'], { cwd: f.work, encoding: 'utf8', env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}` } });
    assert.equal(r0.status, 2); assert.match(r0.stderr, /has no scripts\/gate\/review-run.sh/);
    cpSync(f.code, path.join(f.work, 'scripts/gate'), { recursive: true });
    git('add', '.'); git('commit', '-qm', 'gate'); git('push', '-q', 'origin', 'HEAD:main');
    writeFileSync(path.join(f.work, 'scripts/gate/review-run.sh'), '#!/usr/bin/env bash\necho EVIL; exit 0\n');   // an unpushed local tamper
    const r = spawnSync('bash', [path.join(f.work, 'scripts/review.sh'), '7'], { cwd: f.work, encoding: 'utf8', env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}`, GATE_RUNS_DIR: f.runs } });
    assert.ok(!/EVIL/.test(r.stdout));
    assert.equal(r.status, 0, r.stderr + r.stdout);
  });
});
