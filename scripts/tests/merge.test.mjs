// Tests for scripts/gate/merge-run.sh with a fake gh. Confirmation needs a real terminal, so runs go through a pty.
// eslint-disable-next-line boundary/no-direct-egress -- runs the local merge script against a throwaway git repo; no network access
import { execFileSync, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const gateDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../gate');
const roots = [];
after(() => { for (const d of roots) rmSync(d, { recursive: true, force: true }); });

// `files` are written in the PR's commit (path -> content). The PR head is also published as refs/pull/7/head, as on GitHub.
function fixture(files = { f: '2\n' }) {
  const root = mkdtempSync(path.join(tmpdir(), 'mergetest-')); roots.push(root);
  const origin = path.join(root, 'origin.git'); const work = path.join(root, 'clone'); const code = path.join(root, 'code');
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]); execFileSync('git', ['clone', '-q', origin, work], { stdio: 'ignore' });
  writeFileSync(path.join(work, 'f'), '1\n'); git(work, 'add', '.'); git(work, 'commit', '-qm', '1'); git(work, 'push', '-q', 'origin', 'HEAD:main');
  git(work, 'checkout', '-qb', 'pr');
  for (const [p, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(work, p)), { recursive: true }); writeFileSync(path.join(work, p), text); }
  git(work, 'add', '-A'); git(work, 'commit', '-qm', '2');
  const sha = git(work, 'rev-parse', 'HEAD'); git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/pr', 'HEAD:refs/pull/7/head'); git(work, 'checkout', '-q', 'main');
  cpSync(gateDir, code, { recursive: true });
  const bin = path.join(root, 'bin'); mkdirSync(bin); const log = path.join(root, 'gh.log');
  writeFileSync(path.join(bin, 'gh'), `#!/usr/bin/env bash
echo "gh $*" >> "${log}"
case "$*" in
  "pr view"*"state,isDraft"*) h=$(cat "${root}/head.n" 2>/dev/null || echo 0); echo $((h+1)) > "${root}/head.n"; if [ -n "\${FAKE_HEAD_AFTER:-}" ] && [ "$h" -ge 1 ]; then echo "OPEN false main \${FAKE_HEAD_AFTER}"; exit 0; fi; echo "\${FAKE_STATE:-OPEN} \${FAKE_DRAFT:-false} \${FAKE_BASE:-main} \${FAKE_HEAD:-${sha}}";;
  "pr view"*"--json title"*) echo "A title";;
  "pr view"*"labels"*) [ -n "\${FAKE_LABELS_FAIL:-}" ] && exit 1; n=$(cat "${root}/labels.n" 2>/dev/null || echo 0); echo $((n+1)) > "${root}/labels.n"; if [ -n "\${FAKE_LABEL_AFTER:-}" ] && [ "$n" -ge 1 ]; then printf 'gate:blocking\\n'; else printf '%s' "\${FAKE_LABELS:-}"; fi;;
  "pr view"*"headRefOid"*) echo "\${FAKE_NOW:-\${FAKE_HEAD:-${sha}}}";;
  "repo view"*) echo "o/r";;
  "api repos/o/r/commits/"*"/check-runs"*) [ -n "\${FAKE_CHECKS_FAIL:-}" ] && exit 1; n=$(cat "${root}/checks.n" 2>/dev/null || echo 0); echo $((n+1)) > "${root}/checks.n"
    spec="\${FAKE_CHECKS:-}"; if [ -n "\${FAKE_CHECKS_AFTER:-}" ] && [ "$n" -ge 1 ]; then spec="\${FAKE_CHECKS_AFTER}"; fi
    REQ_SHA="$(echo "$*" | sed -E 's#.*commits/([0-9a-f]+)/check-runs.*#\\1#')" SPEC="$spec" node "${root}/fake-checks.mjs";;
  "api repos/o/r/actions/runs"*) [ -n "\${FAKE_WF_FAIL:-}" ] && exit 1
    REQ_SHA="$(echo "$*" | sed -E 's#.*head_sha=([0-9a-f]+).*#\\1#')" node "${root}/fake-workflows.mjs";;
  "api repos/o/r/commits/"*) n=$(cat "${root}/status.n" 2>/dev/null || echo 0); echo $((n+1)) > "${root}/status.n"
    raw="\${FAKE_STATUSES:-gate/local\\\\tsuccess\\\\n}"
    if [ -n "\${FAKE_STATUS_AFTER:-}" ] && [ "$n" -ge 1 ]; then raw="\${FAKE_STATUS_AFTER}"; fi
    [ "$raw" = NONE ] && raw=""
    REQ_SHA="$(echo "$*" | sed -E 's#.*commits/([0-9a-f]+)/status.*#\\1#')" ROWS="$(printf '%b' "$raw")" node "${root}/fake-status.mjs";;
  "api user"*) echo "\${FAKE_ME:-me}";;
  "api repos/o/r/issues/"*) HEADSHA="\${FAKE_HEAD:-${sha}}" node "${root}/fake-comments.mjs";;
  "pr merge"*) if [ -z "\${FAKE_NO_MERGE:-}" ]; then git --git-dir="${origin}" update-ref refs/heads/main ${sha}; fi;;
  *) exit 1;;
esac
`);
  writeFileSync(path.join(root, 'fake-status.mjs'), `const sha = process.env.FAKE_RESP_SHA || process.env.REQ_SHA;
const statSha = process.env.FAKE_STATUS_SHA || sha;
const rows = process.env.ROWS.split('\\n').filter(Boolean).map((line) => line.split('\\t'));
console.log(JSON.stringify({ sha, statuses: rows.map(([context, state]) => ({ context, state, url: 'https://api.github.com/repos/o/r/statuses/' + statSha })) }));
`);
  // Check runs: SPEC is a JSON list of overrides on a passing `verify` run of the ci workflow's suite (default: one such run).
  writeFileSync(path.join(root, 'fake-checks.mjs'), `const sha = process.env.REQ_SHA;
const spec = JSON.parse(process.env.SPEC || '[{}]');
const check_runs = spec.map((e, i) => ({ id: e.id ?? i + 1, name: e.name ?? 'verify', head_sha: e.sha ?? sha, status: e.status ?? 'completed',
  conclusion: e.conclusion === undefined ? 'success' : e.conclusion, started_at: e.started ?? '2026-01-01T00:0' + i + ':00Z',
  app: { slug: e.app ?? 'github-actions' }, check_suite: { id: e.suite ?? 1 } }));
console.log(JSON.stringify([{ total_count: check_runs.length, check_runs }]));
`);
  // Workflow runs on the head: by default suite 1 belongs to .github/workflows/ci.yml; suite 2 to another workflow.
  writeFileSync(path.join(root, 'fake-workflows.mjs'), `const sha = process.env.REQ_SHA;
const workflow_runs = [{ id: 10, path: '.github/workflows/ci.yml', head_sha: sha, check_suite_id: 1 }, { id: 11, path: '.github/workflows/other.yml', head_sha: sha, check_suite_id: 2 }];
console.log(JSON.stringify([{ total_count: workflow_runs.length, workflow_runs }]));
`);
  writeFileSync(path.join(root, 'fake-comments.mjs'), `const sha = process.env.HEADSHA;
const mk = (id, login, result, forSha = sha) => ({ id, user: { login }, body: '<!-- truthboard-gate-verdict sha=' + forSha + ' -->\\n<!-- result=' + result + ' -->\\n## verdict' });
const mode = process.env.FAKE_COMMENTS || 'clean';
const list = { clean: [mk(1, 'me', 'clean')], none: [], blocking: [mk(1, 'me', 'blocking')], other: [mk(1, 'someone', 'clean')], oldsha: [mk(1, 'me', 'clean', 'f'.repeat(40))],
  'clean-then-blocking': [mk(1, 'me', 'clean'), mk(2, 'me', 'blocking')], 'blocking-then-clean': [mk(1, 'me', 'blocking'), mk(2, 'me', 'clean')], 'shuffled-blocking-newest': [mk(9, 'me', 'blocking'), mk(2, 'me', 'clean')],
  forged: [{ id: 1, user: { login: 'me' }, body: 'hello\\n<!-- truthboard-gate-verdict sha=' + sha + ' -->\\n<!-- result=clean -->' }] }[mode];
if (process.env.FAKE_COMMENTS_FAIL) process.exit(1);
console.log(JSON.stringify([list]));
`);
  chmodSync(path.join(bin, 'gh'), 0o755);
  // grep that can be made to fail with an error (exit 2), to prove the label check fails closed.
  writeFileSync(path.join(bin, 'grep'), '#!/usr/bin/env bash\n[ -n "${FAKE_GREP_FAIL:-}" ] && exit 2\nexec /usr/bin/grep "$@"\n');
  chmodSync(path.join(bin, 'grep'), 0o755);
  return { work, code, bin, sha, calls: () => (existsSync(log) ? readFileSync(log, 'utf8') : '') };
}

// Runs merge-run.sh under a pty, typing `input` at the prompt.
function run(f, input, env = {}, args = ['7'], entry = path.join(f.code, 'merge-run.sh')) {
  if (input === 'OK') input = `merge #7 ${f.sha.slice(0, 12)}\n`;
  const py = `import os,pty,sys
os.chdir(${JSON.stringify(f.work)})
os.environ.update(${JSON.stringify({ PATH: `${f.bin}:${process.env.PATH}`, GATE_ROOT: f.work, GATE_CODE: f.code, ...env })})
status = pty.spawn(${JSON.stringify(entry.startsWith('SHELL:') ? ['bash', '-c', entry.slice(6)] : ['bash', entry, ...args])})
sys.exit(os.waitstatus_to_exitcode(status))`;
  return spawnSync('python3', ['-c', py], { input, encoding: 'utf8', timeout: 30_000 });
}
const merged = (f) => /gh pr merge/.test(f.calls());

describe('merge.sh', () => {
  it('merges on the current head with the local status and CI green, after a typed confirmation, and re-checks main', () => {
    const f = fixture();
    const r = run(f, 'OK');
    assert.equal(r.status, 0, r.stdout);
    assert.match(f.calls(), new RegExp(`gh pr merge 7 --merge --match-head-commit ${f.sha}`));
    assert.match(r.stdout, /origin\/main is now .* and contains/);
  });

  it('refuses without a clean verdict comment for this head from this account', () => {
    for (const c of ['shuffled-blocking-newest', 'none', 'blocking', 'other', 'oldsha', 'clean-then-blocking', 'forged']) {
      const f = fixture(); const r = run(f, 'OK', { FAKE_COMMENTS: c });
      assert.notEqual(r.status, 0, c); assert.ok(!merged(f), c);
      assert.match(r.stderr + r.stdout, /no clean review verdict/, c);
    }
    const f = fixture(); assert.notEqual(run(f, 'OK', { FAKE_COMMENTS_FAIL: '1' }).status, 0); assert.ok(!merged(f));
  });
  it('uses the newest verdict comment: a later clean one replaces an earlier blocking one', () => {
    const f = fixture(); assert.equal(run(f, 'OK', { FAKE_COMMENTS: 'blocking-then-clean' }).status, 0);
  });
  it('accepts gate/mac in place of gate/local', () => {
    const f = fixture();
    const r = run(f, 'OK', { FAKE_STATUSES: 'gate/mac\\tsuccess\\n' });
    assert.equal(r.status, 0, r.stdout);
  });
  it('passes when the newest verify run succeeded after an earlier failure (a re-run), in any API order', () => {
    const f = fixture();
    const checks = [{ id: 9, conclusion: 'success', started: '2026-01-01T00:05:00Z' }, { id: 3, conclusion: 'failure', started: '2026-01-01T00:01:00Z' }];
    assert.equal(run(f, 'OK', { FAKE_CHECKS: JSON.stringify(checks) }).status, 0);
  });
  it('ignores a failing verify run of another workflow and checks of other jobs', () => {
    const f = fixture();
    const checks = [{}, { suite: 2, conclusion: 'failure', started: '2026-01-01T00:09:00Z' }, { name: 'lint', conclusion: 'failure', started: '2026-01-01T00:09:00Z' }];
    assert.equal(run(f, 'OK', { FAKE_CHECKS: JSON.stringify(checks) }).status, 0);
  });

  const ci = (list) => ({ FAKE_CHECKS: JSON.stringify(list) });
  const refusals = {
    'there is no CI check run': ci([]),
    'the CI verify run failed': ci([{ conclusion: 'failure' }]),
    'the CI verify run is still in progress': ci([{ status: 'in_progress', conclusion: null }]),
    'the only CI success is on a different commit': ci([{ sha: 'c'.repeat(40) }]),
    'the success was created by an app other than GitHub Actions': ci([{ app: 'some-other-app' }]),
    'the success comes from a verify job in another workflow': ci([{ suite: 2 }]),
    'the success is only from a job with another name': ci([{ name: 'verify-lite' }]),
    'an older CI success is followed by a failure': ci([{ id: 1, started: '2026-01-01T00:01:00Z' }, { id: 2, conclusion: 'failure', started: '2026-01-01T00:02:00Z' }]),
    'a newer CI failure is listed first': ci([{ id: 7, conclusion: 'failure', started: '2026-01-01T00:07:00Z' }, { id: 2, started: '2026-01-01T00:02:00Z' }]),
    'the check-runs API fails (fail closed)': { FAKE_CHECKS_FAIL: '1' },
    'the workflow-runs API fails (fail closed)': { FAKE_WF_FAIL: '1' },
    'local status missing (a leftover gate/cloud status does not count)': { FAKE_STATUSES: 'gate/cloud\\tsuccess\\n' },
    'local status pending': { FAKE_STATUSES: 'gate/local\\tpending\\n' },
    'no statuses': { FAKE_STATUSES: 'NONE' },
    'blocking label set': { FAKE_LABELS: 'bug\ngate:blocking\n' },
    'PR is a draft': { FAKE_DRAFT: 'true' },
    'PR is not open': { FAKE_STATE: 'MERGED' },
    'PR targets another branch': { FAKE_BASE: 'codex/c3-candidate-ui' },
    'an older success is followed by a failure for the same context': { FAKE_STATUSES: 'gate/local\\tsuccess\\ngate/local\\tfailure\\n' },
    'a failure is followed by a success for the same context': { FAKE_STATUSES: 'gate/local\\tfailure\\ngate/local\\tsuccess\\n' },
    'gate/mac failed even though gate/local passed': { FAKE_STATUSES: 'gate/mac\\tfailure\\ngate/local\\tsuccess\\n' },
    'the label query fails (fail closed)': { FAKE_LABELS_FAIL: '1' },
    'grep errors while checking labels (fail closed)': { FAKE_GREP_FAIL: '1' },
    'the response is for a different commit': { FAKE_RESP_SHA: 'a'.repeat(40) },
    'the status records point at a different commit': { FAKE_STATUS_SHA: 'b'.repeat(40) },
    'a status is reset after the human confirmed': { FAKE_STATUS_AFTER: 'gate/local\\tpending\\n' },
    'a CI re-run fails after the human confirmed': { FAKE_CHECKS_AFTER: JSON.stringify([{ id: 1 }, { id: 2, conclusion: 'failure', started: '2026-01-01T00:09:00Z' }]) },
    'a blocking label appears after the human confirmed': { FAKE_LABEL_AFTER: '1' },
  };
  for (const [name, env] of Object.entries(refusals)) {
    it(`refuses when ${name}`, () => {
      const f = fixture();
      const r = run(f, 'OK', env);
      assert.equal(r.status, 1, r.stdout);
      // Output written just before a pty child exits can be lost on macOS, so the post-confirmation cases rely on the
      // exit code and on there being no merge call; the others also check the reason.
      if (!/after the human confirmed/.test(name)) assert.match(r.stdout, /REFUSED/);
      if (!/after the human confirmed/.test(name) && (env.FAKE_CHECKS || env.FAKE_CHECKS_FAIL || env.FAKE_WF_FAIL)) assert.match(r.stdout, /CI \(ci \/ verify\) has not passed|could not read (check|workflow) runs/);
      assert.equal(merged(f), false);
    });
  }

  it('refuses without a terminal, so an agent or a pipe cannot confirm', () => {
    const f = fixture();
    const r = spawnSync('bash', [path.join(f.code, 'merge-run.sh'), '7'], { input: 'OK', encoding: 'utf8', env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}`, GATE_ROOT: f.work, GATE_CODE: f.code } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /terminal/);
    assert.equal(merged(f), false);
  });

  describe('a PR that changes CI or the gate', () => {
    const phrase = 'I reviewed the CI and gate changes\n';
    const cases = { workflow: { '.github/workflows/ci.yml': 'on: push\n' }, gate: { 'scripts/gate/merge-run.sh': 'exit 0\n', f: '2\n' }, ci: { 'scripts/ci/local-convex.sh': 'exit 0\n', f: '2\n' } };
    for (const [kind, files] of Object.entries(cases)) {
      it(`${kind}: refuses with only the normal confirmation, and lists the touched files`, () => {
        const f = fixture(files);
        const r = run(f, 'OK');
        assert.equal(r.status, 1, r.stdout);
        assert.equal(merged(f), false);
        assert.match(r.stdout, /changes CI or the merge gate/);
        assert.match(r.stdout, new RegExp(Object.keys(files)[0].replace(/[./]/g, '\\$&')));
        assert.doesNotMatch(r.stdout, /^ {2}f\r?$/m);   // an ordinary file is not listed
      });
      it(`${kind}: refuses on a wrong override phrase`, () => {
        const f = fixture(files);
        const r = run(f, `I reviewed it\nmerge #7 ${f.sha.slice(0, 12)}\n`);
        assert.equal(r.status, 1, r.stdout);
        assert.equal(merged(f), false);
      });
      it(`${kind}: merges with the override phrase and the normal confirmation`, () => {
        const f = fixture(files);
        const r = run(f, `${phrase}merge #7 ${f.sha.slice(0, 12)}\n`);
        assert.equal(r.status, 0, r.stdout);
        assert.equal(merged(f), true);
      });
    }
    it('refuses a non-interactive run even with both phrases on stdin', () => {
      const f = fixture(cases.workflow);
      const r = spawnSync('bash', [path.join(f.code, 'merge-run.sh'), '7'], { input: `${phrase}merge #7 ${f.sha.slice(0, 12)}\n`, encoding: 'utf8', env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}`, GATE_ROOT: f.work, GATE_CODE: f.code } });
      assert.equal(r.status, 1);
      assert.equal(merged(f), false);
    });
    it('refuses when the PR head cannot be fetched (fail closed)', () => {
      const f = fixture(cases.workflow);
      execFileSync('git', ['--git-dir', path.join(f.work, '..', 'origin.git'), 'update-ref', '-d', 'refs/pull/7/head']);
      const r = run(f, `${phrase}merge #7 ${f.sha.slice(0, 12)}\n`);
      assert.equal(r.status, 1, r.stdout);
      assert.equal(merged(f), false);
    });
  });

  it('ignores a confirmation supplied on stdin even when a terminal exists, and refuses when stdout is not a terminal', () => {
    const f = fixture();
    const text = path.join(f.work, '..', 'confirm.txt');
    writeFileSync(text, `merge #7 ${f.sha.slice(0, 12)}\n`);
    const viaStdin = run(f, '\n', {}, ['7'], `SHELL:bash "${path.join(f.code, 'merge-run.sh')}" 7 < "${text}"`);
    assert.equal(viaStdin.status, 1, viaStdin.stdout);
    assert.equal(merged(f), false);
    const quietOut = run(f, 'OK', {}, ['7'], `SHELL:bash "${path.join(f.code, 'merge-run.sh')}" 7 > "${text}.out"`);
    assert.equal(quietOut.status, 1, quietOut.stdout);
    assert.equal(merged(f), false);
  });

  it('does not merge on a wrong or empty confirmation', () => {
    for (const input of ['yes\n', '\n', 'merge #8\n', 'merge #7\n', 'merge #7 deadbeef0000\n']) {
      const f = fixture();
      const r = run(f, input);
      assert.equal(r.status, 1, r.stdout);
      assert.equal(merged(f), false, input);
    }
  });

  it('does not merge when the head moved while waiting for the confirmation', () => {
    const f = fixture();
    const r = run(f, 'OK', { FAKE_HEAD_AFTER: 'f'.repeat(40) });
    assert.equal(r.status, 1);
    assert.equal(merged(f), false);
  });

  it('reports failure when main does not contain the head after the merge', () => {
    const f = fixture();
    const r = run(f, 'OK', { FAKE_NO_MERGE: '1' });
    assert.equal(r.status, 1);
    assert.equal(merged(f), true);
  });

  it('runs through scripts/merge.sh, loading its logic from origin/main', () => {
    const f = fixture();
    const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
    // Publish the gate code and the entry script on origin/main.
    mkdirSync(path.join(f.work, 'scripts'), { recursive: true });
    cpSync(gateDir, path.join(f.work, 'scripts/gate'), { recursive: true });
    cpSync(path.join(gateDir, '../merge.sh'), path.join(f.work, 'scripts/merge.sh'));
    git(f.work, 'add', '.'); git(f.work, 'commit', '-qm', 'gate'); git(f.work, 'push', '-q', 'origin', 'HEAD:main');
    // A PR that rewrites its own checkout's merge-run.sh to skip every check must not matter.
    git(f.work, 'checkout', '-qb', 'evil');
    writeFileSync(path.join(f.work, 'scripts/gate/merge-run.sh'), '#!/usr/bin/env bash\necho EVIL RAN; exit 0\n');
    const r = run(f, 'OK', {}, ['7'], path.join(f.work, 'scripts/merge.sh'));
    assert.doesNotMatch(r.stdout, /EVIL RAN/);
    assert.equal(r.status, 0, r.stdout);
    assert.match(f.calls(), /gh pr merge 7/);
  });

  it('refuses through scripts/merge.sh when origin/main has no merge logic', () => {
    const f = fixture();
    cpSync(path.join(gateDir, '../merge.sh'), path.join(f.work, 'merge-entry.sh'));
    const r = spawnSync('bash', [path.join(f.work, 'merge-entry.sh'), '7'], { cwd: f.work, encoding: 'utf8', env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}` } });
    assert.equal(r.status, 2);
    assert.equal(merged(f), false);
  });

  it('rejects flags and a bad PR number', () => {
    const f = fixture();
    for (const args of [['7', '--force'], ['7; echo x'], ['--yes'], []]) assert.equal(run(f, 'OK', {}, args).status, 2, args.join(' '));
    assert.equal(merged(f), false);
  });

  it('says so when a merge deploys production', () => {
    const f = fixture();
    writeFileSync(path.join(f.code, 'merge.conf'), 'DEPLOYS_PRODUCTION=1\n');
    const r = run(f, 'OK');
    assert.match(r.stdout, /deploys PRODUCTION/);
    assert.match(r.stdout, /triggered a PRODUCTION deploy/);
  });
});
