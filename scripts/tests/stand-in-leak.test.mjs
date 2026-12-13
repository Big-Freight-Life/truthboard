import test from 'node:test';
import assert from 'node:assert/strict';
// eslint-disable-next-line boundary/no-direct-egress -- spawns the local npm build only; no network access
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STAND_IN_MARKER, STAND_IN_MARKERS, filesContainingMarker } from '../stand-in-marker.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const distDir = '.next-leak-check';

test('the marker scan finds the marker anywhere in an output tree (control)', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'marker-'));
  try {
    await mkdir(path.join(dir, 'static', 'chunks'), { recursive: true });
    await writeFile(path.join(dir, 'static', 'chunks', 'a.js'), `x="${STAND_IN_MARKER}"`);
    await writeFile(path.join(dir, 'clean.js'), 'nothing here');
    assert.deepEqual(await filesContainingMarker(dir), [path.join(dir, 'static', 'chunks', 'a.js')]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('each stand-in-only string alone is enough to be flagged, so removing the marker comment cannot hide a leak', async () => {
  assert.ok(STAND_IN_MARKERS.length >= 3);
  for (const marker of STAND_IN_MARKERS) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'marker-'));
    try {
      await writeFile(path.join(dir, 'a.js'), `x="${marker}"`);
      assert.equal((await filesContainingMarker(dir)).length, 1, marker);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

test('only the top-level dev-server scratch directory is skipped; a nested directory named dev is still scanned', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'marker-'));
  try {
    await mkdir(path.join(dir, 'dev'), { recursive: true });
    await mkdir(path.join(dir, 'server', 'dev'), { recursive: true });
    await writeFile(path.join(dir, 'dev', 'scratch.js'), `x="${STAND_IN_MARKER}"`);
    assert.deepEqual(await filesContainingMarker(dir), []);
    await writeFile(path.join(dir, 'server', 'dev', 'chunk.js'), `x="${STAND_IN_MARKER}"`);
    assert.deepEqual(await filesContainingMarker(dir), [path.join(dir, 'server', 'dev', 'chunk.js')]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// Root ignores file permissions (cloud sandboxes run as root), so a file can't be made unreadable there.
const runningAsRoot = typeof process.getuid === 'function' && process.getuid() === 0;
test('an unreadable file fails the scan instead of being treated as clean', { skip: runningAsRoot && 'root ignores file permissions' }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'marker-'));
  try {
    const file = path.join(dir, 'locked.js');
    await writeFile(file, 'harmless');
    await chmod(file, 0o000);
    await assert.rejects(filesContainingMarker(dir), /EACCES|EPERM/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('every stand-in-only string really exists in the stand-in source (so the scan strings are not stale)', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(path.join(repo, 'apps/web/lib/session/stand-in.ts'), 'utf8');
  for (const marker of STAND_IN_MARKERS) assert.ok(source.includes(marker), marker);
});

test('the stand-in source file carries the marker (so the scan is meaningful)', async () => {
  const { readFile } = await import('node:fs/promises');
  assert.ok((await readFile(path.join(repo, 'apps/web/lib/session/stand-in.ts'), 'utf8')).includes(STAND_IN_MARKER));
});

test('a production build made with E2E_TEST_MODE=1 contains no stand-in marker', { timeout: 280_000 }, async () => {
  const outDir = path.join(repo, 'apps/web', distDir);
  await rm(outDir, { recursive: true, force: true });
  try {
    const build = spawnSync('npm', ['run', 'build', '--workspace', '@truthboard/web'], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'production', E2E_TEST_MODE: '1', TRUTHBOARD_DIST_DIR: distDir },
    });
    assert.equal(build.status, 0, `${build.stdout}\n${build.stderr}`);
    assert.deepEqual(await filesContainingMarker(outDir), []);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});
