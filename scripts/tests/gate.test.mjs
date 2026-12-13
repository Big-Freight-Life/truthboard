// Tests for the merge-gate scripts: lock races, stale and reused-PID locks, signal handling, missing tools,
// skip counting, and the post/no-post decision. gh is faked on PATH; no network and no real repository are used.
import assert from 'node:assert/strict';
// eslint-disable-next-line boundary/no-direct-egress -- runs the local gate shell scripts against a throwaway git repo; no network access
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { countSkips } from '../gate/skip-count.mjs';

const gateDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../gate');
const tmpRoots = [];
const tmp = (prefix) => { const d = mkdtempSync(path.join(tmpdir(), `gatetest-${prefix}-`)); tmpRoots.push(d); return d; };
after(() => { for (const d of tmpRoots) rmSync(d, { recursive: true, force: true }); });
const sh = (script, opts = {}) => spawnSync('bash', ['-c', script], { encoding: 'utf8', ...opts });
const lib = `. "${gateDir}/lock.sh"`;

describe('lock', () => {
  it('acquires, refuses a second holder, and releases only for its owner', () => {
    const d = tmp('lock'); const lock = path.join(d, 'gate.lock');
    const r = sh(`${lib}
      sleep 30 & holder=$!
      gate_lock_acquire "${lock}" $holder 5 || exit 10
      gate_lock_acquire "${lock}" $$ 1 && exit 11      # a live holder blocks us until the timeout
      gate_lock_release "${lock}" $$                    # not the owner: must not remove it
      [ -L "${lock}" ] || exit 12
      gate_lock_release "${lock}" $holder
      [ -e "${lock}" ] && exit 13
      kill $holder; exit 0`);
    assert.equal(r.status, 0, r.stderr);
  });

  it('breaks a lock whose holder has died', () => {
    const d = tmp('stale'); const lock = path.join(d, 'gate.lock');
    const r = sh(`${lib}
      sleep 0.1 & dead=$!; wait $dead
      ln -s "$dead@Mon_Jan__1_00:00:00_2001" "${lock}"
      gate_lock_acquire "${lock}" $$ 5 || exit 10
      [ "$(readlink "${lock}")" = "$(gate_lock_identity $$)" ]`);
    assert.equal(r.status, 0, r.stderr);
  });

  it('treats a live pid with a different start time as a reused pid and breaks the lock', () => {
    const d = tmp('reuse'); const lock = path.join(d, 'gate.lock');
    const r = sh(`${lib}
      sleep 30 & other=$!
      ln -s "$other@Mon_Jan__1_00:00:00_2001" "${lock}"   # same pid, wrong start time
      gate_lock_acquire "${lock}" $$ 5 || { kill $other; exit 10; }
      kill $other; [ "$(readlink "${lock}")" = "$(gate_lock_identity $$)" ]`);
    assert.equal(r.status, 0, r.stderr);
  });

  it('never lets two contenders hold the lock at once', async () => {
    const d = tmp('race'); const lock = path.join(d, 'gate.lock'); const log = path.join(d, 'events');
    writeFileSync(log, '');
    const worker = (n) => new Promise((resolve) => {
      const p = spawn('bash', ['-c', `${lib}
        gate_lock_acquire "${lock}" $$ 60 || exit 10
        echo "enter ${n}" >> "${log}"; sleep 0.15; echo "exit ${n}" >> "${log}"
        gate_lock_release "${lock}" $$`], { stdio: 'ignore' });
      p.on('exit', (code) => resolve(code));
    });
    const codes = await Promise.all(Array.from({ length: 8 }, (_, i) => worker(i)));
    assert.deepEqual(codes, Array(8).fill(0));
    const events = readFileSync(log, 'utf8').trim().split('\n');
    assert.equal(events.length, 16);
    for (let i = 0; i < events.length; i += 2) {
      const [a, n] = events[i].split(' '); const [b, m] = events[i + 1].split(' ');
      assert.equal(a, 'enter'); assert.equal(b, 'exit'); assert.equal(n, m, `critical sections overlapped: ${events.join(',')}`);
    }
    assert.equal(existsSync(lock), false);
  });

  it('times out when the holder stays alive', () => {
    const d = tmp('timeout'); const lock = path.join(d, 'gate.lock');
    const r = sh(`${lib}
      sleep 30 & holder=$!
      gate_lock_acquire "${lock}" $holder 5
      gate_lock_acquire "${lock}" $$ 2; rc=$?; kill $holder; exit $rc`);
    assert.equal(r.status, 1);
  });
});

describe('skip count', () => {
  it('reads vitest, node --test and playwright summaries, ignoring colour codes', () => {
    assert.equal(countSkips('\u001b[2m     Tests \u001b[22m \u001b[1m257 passed\u001b[22m | 3 skipped (260)\n Test Files 1 skipped'), 3);
    assert.equal(countSkips('# tests 9\n# skipped 2\n# todo 0'), 2);
    assert.equal(countSkips('ℹ skipped 4'), 4);
    assert.equal(countSkips('  15 passed (14s)\n  2 skipped\n'), 2);
    assert.equal(countSkips('nothing relevant skipped here'), 0);
  });
  it('fails on a missing log instead of counting zero', () => {
    const r = spawnSync('node', [path.join(gateDir, 'skip-count.mjs'), '/nonexistent/log'], { encoding: 'utf8' });
    assert.equal(r.status, 2);
  });
});

// ---- run.sh against a throwaway repository and a fake gh ----

function fixture({ stages, baseline = 0 } = {}) {
  const root = tmp('run');
  const origin = path.join(root, 'origin.git'); const work = path.join(root, 'clone'); const code = path.join(root, 'code');
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, work], { stdio: 'ignore' });
  writeFileSync(path.join(work, 'file.txt'), 'one\n');
  git(work, 'add', '.'); git(work, 'commit', '-qm', 'one'); git(work, 'push', '-q', 'origin', 'HEAD:main');
  git(work, 'checkout', '-qb', 'pr'); writeFileSync(path.join(work, 'file.txt'), 'two\n'); git(work, 'commit', '-qam', 'two');
  const sha = git(work, 'rev-parse', 'HEAD'); git(work, 'push', '-q', 'origin', 'HEAD:refs/pull/7/head');
  git(work, 'checkout', '-q', 'main');
  cpSync(gateDir, code, { recursive: true });
  // The ratchet reads the unit, e2e and e2e-prod logs, so every fixture produces all three.
  const required = 'e2e\techo "  3 passed"\ne2e-prod\techo "  1 passed"\n';
  writeFileSync(path.join(code, 'stages.txt'), (stages ?? 'unit\techo "Tests  1 passed"\n') + required);
  writeFileSync(path.join(code, 'skip-baseline.json'), JSON.stringify({ skips: baseline }));
  const bin = path.join(root, 'bin'); mkdirSync(bin);
  const ghLog = path.join(root, 'gh.log');
  writeFileSync(path.join(bin, 'gh'), `#!/usr/bin/env bash
echo "gh $*" >> "${ghLog}"
case "$*" in
  *"headRefOid,state,baseRefName"*) echo "\${FAKE_STATE:-OPEN} ${sha} main";;
  "pr view"*"headRefOid"*) echo "\${FAKE_NOW:-${sha}}";;
  "repo view"*) echo "o/r";;
  api*) ;;
  *) exit 1;;
esac
`);
  chmodSync(path.join(bin, 'gh'), 0o755);
  return { root, work, code, bin, ghLog, sha, ghCalls: () => (existsSync(ghLog) ? readFileSync(ghLog, 'utf8') : '') };
}
const runGate = (f, env = {}, args = ['7']) => spawnSync('bash', [path.join(f.code, 'run.sh'), ...args], {
  encoding: 'utf8', timeout: 60_000,
  env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}`, GATE_ROOT: f.work, GATE_CODE: f.code, GATE_NO_TOOLCHAIN: '1', GATE_BASE_REF: 'origin/main', ...env },
});
const worktrees = (f) => execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: f.work, encoding: 'utf8' }).split('\n').filter((l) => l.startsWith('worktree ')).length;

describe('run.sh', () => {
  it('posts gate/local success on the current head only after every stage passes', () => {
    const f = fixture();
    const r = runGate(f);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /unit +PASS/);
    assert.match(f.ghCalls(), new RegExp(`api repos/o/r/statuses/${f.sha} -f state=success -f context=gate/local`));
    assert.equal(worktrees(f), 1, 'the gate worktree must be removed');
    assert.equal(existsSync(path.join(f.work, '.git', 'gate.lock')), false, 'the lock must be released');
  });

  it('posts nothing when a stage fails, and reports the failing stage', () => {
    const f = fixture({ stages: 'unit\techo "Tests  1 passed"\nlint\techo boom >&2; exit 3\n' });
    const r = runGate(f);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /lint +FAIL/);
    assert.match(r.stdout, /boom/);
    assert.doesNotMatch(f.ghCalls(), /api repos/);
  });

  it('fails the skip ratchet when skips exceed the baseline, and posts nothing', () => {
    const f = fixture({ stages: 'unit\techo "Tests  1 passed | 2 skipped"\n', baseline: 1 });
    const r = runGate(f);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /skip-ratchet +FAIL/);
    assert.doesNotMatch(f.ghCalls(), /api repos/);
  });

  it('never posts from a partial run, however green', () => {
    const f = fixture();
    for (const env of [{ GATE_ONLY: 'unit' }, { GATE_NO_POST: '1' }]) {
      const r = runGate(f, env);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /not posted/);
    }
    assert.doesNotMatch(f.ghCalls(), /api repos/);
  });

  it('does not post when the head moved during the run', () => {
    const f = fixture();
    const r = runGate(f, { FAKE_NOW: 'f'.repeat(40) });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /head moved/);
    assert.doesNotMatch(f.ghCalls(), /api repos/);
  });

  it('refuses a PR that is not open', () => {
    const f = fixture();
    const r = runGate(f, { FAKE_STATE: 'MERGED' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /not OPEN/);
  });

  it('rejects a bad PR argument and a missing tool', () => {
    const f = fixture();
    assert.equal(runGate(f, {}, ['7; rm -rf /']).status, 2);
    assert.equal(runGate(f, {}, []).status, 2);
    const noGh = spawnSync('bash', [path.join(f.code, 'run.sh'), '7'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, GATE_ROOT: f.work, GATE_CODE: f.code, GATE_NO_TOOLCHAIN: '1' } });
    assert.equal(noGh.status, 2);
    assert.match(noGh.stderr, /missing tool/);
  });

  it('breaks a stale lock left by a dead run and proceeds', () => {
    const f = fixture();
    execFileSync('ln', ['-s', '999999@Mon_Jan__1_00:00:00_2001', path.join(f.work, '.git', 'gate.lock')]);
    const r = runGate(f);
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });

  for (const sig of ['TERM', 'INT', 'HUP']) {
    it(`on ${sig} kills the whole process group, removes the worktree and releases the lock`, async () => {
      const f = fixture({ stages: 'unit\tsleep 300 & echo $! > "$GATE_LOGS/child.pid"; wait\n' });
      const marker = path.join(f.root, 'child.pid');
      const stages = `unit\t(sleep 300 & echo $! > "${marker}"; wait)\ne2e\ttrue\ne2e-prod\ttrue\n`;
      writeFileSync(path.join(f.code, 'stages.txt'), stages);
      const p = spawn('bash', [path.join(f.code, 'run.sh'), '7'], {
        stdio: 'ignore',
        env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}`, GATE_ROOT: f.work, GATE_CODE: f.code, GATE_NO_TOOLCHAIN: '1', GATE_BASE_REF: 'origin/main' },
      });
      const exited = new Promise((resolve) => p.on('exit', (code, signal) => resolve({ code, signal })));
      // Up to 30 s: under a full gate run on a busy laptop the stage can take longer than 10 s to start.
      for (let i = 0; i < 300 && !existsSync(marker); i++) await new Promise((r) => setTimeout(r, 100));
      assert.ok(existsSync(marker), 'the stage never started');
      const child = Number(readFileSync(marker, 'utf8').trim());
      assert.doesNotThrow(() => process.kill(child, 0), 'child should be alive before the signal');
      p.kill(`SIG${sig}`);
      await exited;
      assert.throws(() => process.kill(child, 0), 'the stage child must be gone once the gate exits');
      assert.equal(worktrees(f), 1);
      assert.equal(existsSync(path.join(f.work, '.git', 'gate.lock')), false);
      assert.doesNotMatch(f.ghCalls(), /api repos/);
    });
  }
});
