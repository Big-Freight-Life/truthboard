// Tests for the gate's mutation scoping: mutate-select.mjs (which sweeps a change needs) and mutate.sh (how it runs them).
// eslint-disable-next-line boundary/no-direct-egress -- runs local scripts against a throwaway git repo; no network access
import { execFileSync, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { select } from '../gate/mutate-select.mjs';

const gateDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../gate');
const roots = [];
after(() => { for (const d of roots) rmSync(d, { recursive: true, force: true }); });

describe('mutate-select', () => {
  it('maps areas to sweeps', () => {
    assert.equal(select(['convex/authz/index.ts']), 'authz');
    assert.equal(select(['convex/candidate/sources.ts', 'convex/authz/logs.ts']), 'authz,candidate');
    assert.equal(select(['packages/core/src/scoring.ts']), 'core');
    assert.equal(select(['packages/documents/src/index.ts']), 'documents');
  });
  it('skips changes that cannot touch a mutation target', () => {
    assert.equal(select(['apps/web/app/page.tsx', 'docs/x.md', 'README.md', 'prototype/a.html', 'scripts/merge.sh']), 'none');
    assert.equal(select([]), 'none');
    assert.equal(select(['']), 'none');
  });
  it('shared backend and other packages run the suites that may import them', () => {
    assert.equal(select(['convex/schema.ts']), 'authz,candidate,core');
    assert.equal(select(['packages/egress/src/egress.ts']), 'authz,candidate,core');
  });
  it('a path with a line break cannot hide a second path', () => {
    assert.equal(select(['apps/web/\npackages/core/src/scoring.ts']), 'all');
    assert.equal(select(['apps/web/x\r']), 'all');
  });
  it('runs everything for the sweep tables, the toolchain, the gate itself, and anything unknown', () => {
    for (const f of ['packages/core/scripts/mutate.py', 'package.json', 'package-lock.json', '.nvmrc', 'scripts/gate/mutate-select.mjs', 'convex/vitest.config.mts', 'packages/core/vitest.config.ts', 'tsconfig.base.json', 'packages/documents/package.json', 'mystery.bin']) {
      assert.equal(select(['docs/x.md', f]), 'all', f);
    }
  });
});

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'mutscope-')); roots.push(root);
  const work = path.join(root, 'w'); const bin = path.join(root, 'bin'); const log = path.join(root, 'py.log');
  mkdirSync(path.join(work, 'packages/core/scripts'), { recursive: true }); mkdirSync(bin);
  const git = (...a) => execFileSync('git', a, { cwd: work, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }, stdio: 'ignore' });
  git('init', '-q', '-b', 'main'); writeFileSync(path.join(work, 'a'), '1'); git('add', '.'); git('commit', '-qm', '1'); git('branch', 'base');
  writeFileSync(path.join(bin, 'python3'), `#!/usr/bin/env bash\necho "python3 $*" >> "${log}"\nexit "\${FAKE_PY_RC:-0}"\n`); chmodSync(path.join(bin, 'python3'), 0o755);
  const change = (rel) => { mkdirSync(path.dirname(path.join(work, rel)), { recursive: true }); writeFileSync(path.join(work, rel), 'x'); git('add', '.'); git('commit', '-qm', 'c'); };
  const run = (env = {}) => spawnSync('bash', [path.join(gateDir, 'mutate.sh')], { cwd: work, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GATE_CODE: gateDir, GATE_BASE_REF: 'base', ...env } });
  return { change, run, py: () => (existsSync(log) ? readFileSync(log, 'utf8') : ''), git };
}

describe('mutate.sh', () => {
  it('runs only the sweeps for the touched areas', () => {
    const f = fixture(); f.change('convex/authz/index.ts');
    const r = f.run(); assert.equal(r.status, 0, r.stderr);
    assert.match(f.py(), /python3 scripts\/mutate.py --areas authz\n/);
  });
  it('skips the sweep when nothing relevant changed, and says so', () => {
    const f = fixture(); f.change('apps/web/app/page.tsx');
    const r = f.run(); assert.equal(r.status, 0);
    assert.equal(f.py(), ''); assert.match(r.stdout, /scope: none/);
  });
  it('runs the full sweep for a change it cannot classify', () => {
    const f = fixture(); f.change('mystery.bin');
    f.run(); assert.equal(f.py(), 'python3 scripts/mutate.py\n');
  });
  it('runs the full sweep if the change list cannot be computed', () => {
    const f = fixture(); f.run({ GATE_BASE_REF: 'no-such-ref' }); assert.equal(f.py(), 'python3 scripts/mutate.py\n');
  });
  it('a changed file whose name contains a newline runs the full sweep', () => {
    const f = fixture(); f.change('apps/web/\npackages/core/src/scoring.ts');
    f.run(); assert.equal(f.py(), 'python3 scripts/mutate.py\n');
  });
  it('GATE_MUTATE_ALL forces the full sweep', () => {
    const f = fixture(); f.change('apps/web/app/page.tsx'); f.run({ GATE_MUTATE_ALL: '1' }); assert.equal(f.py(), 'python3 scripts/mutate.py\n');
  });
  it('a failing sweep fails the stage', () => {
    const f = fixture(); f.change('convex/authz/index.ts'); assert.equal(f.run({ FAKE_PY_RC: '1' }).status, 1);
  });
});
