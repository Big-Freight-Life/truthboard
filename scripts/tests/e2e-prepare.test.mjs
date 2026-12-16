// Tests for scripts/e2e-prepare.mjs: it must refuse to put the stand-in key or fixture seeding on any non-local deployment.
// eslint-disable-next-line boundary/no-direct-egress -- runs the local script with a refused target; it exits before any Convex call
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { childEnv, dotenvValue, E2E_INVITE_OPEN_SECRET, localDeploymentOrRefusal, OVERRIDING_VARIABLES } from '../e2e-prepare.mjs';

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../e2e-prepare.mjs');
const none = { envLocal: undefined, env: undefined };

describe('e2e-prepare target check', () => {
  it('accepts only local and anonymous deployments', () => {
    assert.deepEqual(localDeploymentOrRefusal({ CONVEX_DEPLOYMENT: 'anonymous:anonymous-agent' }, none), { ok: true, deployment: 'anonymous:anonymous-agent' });
    assert.deepEqual(localDeploymentOrRefusal({}, { envLocal: '# Deployment used by `npx convex dev`\nCONVEX_DEPLOYMENT=local:local-team-truthboard # team: t\n' }), { ok: true, deployment: 'local:local-team-truthboard' });
    for (const deployment of ['dev:happy-otter-123', 'prod:happy-otter-123', 'preview:branch', 'happy-otter-123', 'local:', 'anonymous:x y', 'local:a;b']) {
      assert.equal(localDeploymentOrRefusal({ CONVEX_DEPLOYMENT: deployment }, none).ok, false, deployment);
    }
  });

  it('refuses when no deployment is set', () => {
    assert.equal(localDeploymentOrRefusal({}, none).ok, false);
    assert.equal(localDeploymentOrRefusal({ CONVEX_DEPLOYMENT: '' }, { envLocal: 'CONVEX_URL=http://127.0.0.1:3210\n', env: '' }).ok, false);
  });

  it('follows the CLI order: the process environment wins over .env.local, which wins over .env', () => {
    assert.equal(localDeploymentOrRefusal({ CONVEX_DEPLOYMENT: 'dev:cloud-1' }, { envLocal: 'CONVEX_DEPLOYMENT=anonymous:anonymous-agent\n' }).ok, false);
    assert.equal(localDeploymentOrRefusal({}, { envLocal: 'CONVEX_DEPLOYMENT=prod:cloud-1\n', env: 'CONVEX_DEPLOYMENT=local:x\n' }).ok, false);
    assert.equal(localDeploymentOrRefusal({}, { env: "CONVEX_DEPLOYMENT='dev:cloud-1'\n" }).ok, false);
  });

  it('refuses when a deploy key or self-hosted target could redirect the CLI, even beside a local deployment', () => {
    for (const name of ['CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY']) {
      assert.equal(localDeploymentOrRefusal({ CONVEX_DEPLOYMENT: 'anonymous:anonymous-agent', [name]: 'x' }, none).ok, false, name);
      assert.equal(localDeploymentOrRefusal({ CONVEX_DEPLOYMENT: 'anonymous:anonymous-agent' }, { envLocal: `${name}=x\n` }).ok, false, `${name} in .env.local`);
    }
  });

  it('reads dotenv values with export, quotes and trailing comments', () => {
    assert.equal(dotenvValue('export CONVEX_DEPLOYMENT="local:a" # note\n', 'CONVEX_DEPLOYMENT'), 'local:a');
    assert.equal(dotenvValue('OTHER_CONVEX_DEPLOYMENT=dev:x\n', 'CONVEX_DEPLOYMENT'), undefined);
  });

  it('takes the last assignment of a repeated variable, as dotenv (and so the Convex CLI) does', () => {
    assert.equal(dotenvValue('CONVEX_DEPLOYMENT=local:a\nCONVEX_DEPLOYMENT=dev:cloud-1\n', 'CONVEX_DEPLOYMENT'), 'dev:cloud-1');
    // A cloud deployment hidden below a local one is refused, in either file.
    assert.equal(localDeploymentOrRefusal({}, { envLocal: 'CONVEX_DEPLOYMENT=local:a\nCONVEX_DEPLOYMENT=dev:cloud-1\n' }).ok, false);
    assert.equal(localDeploymentOrRefusal({}, { env: 'CONVEX_DEPLOYMENT=anonymous:a\nexport CONVEX_DEPLOYMENT=prod:cloud-1\n' }).ok, false);
    assert.deepEqual(localDeploymentOrRefusal({}, { envLocal: 'CONVEX_DEPLOYMENT=dev:cloud-1\nCONVEX_DEPLOYMENT=local:a\n' }), { ok: true, deployment: 'local:a' });
    // A deploy key set by a later line is refused even after an empty one.
    for (const name of OVERRIDING_VARIABLES) {
      assert.equal(localDeploymentOrRefusal({ CONVEX_DEPLOYMENT: 'local:a' }, { envLocal: `${name}=\n${name}=x\n` }).ok, false, name);
    }
  });

  it('runs each Convex call with the checked deployment pinned and every override blanked', () => {
    const env = { PATH: '/bin', CONVEX_DEPLOYMENT: 'anonymous:other', CONVEX_DEPLOY_KEY: 'prod:secret', CONVEX_SELF_HOSTED_URL: 'https://x.example' };
    const child = childEnv(env, 'local:a');
    assert.equal(child.CONVEX_DEPLOYMENT, 'local:a');
    assert.equal(child.PATH, '/bin');
    // Set to "" (not deleted): dotenv never overwrites a variable that is already set, so .env files cannot supply one.
    for (const name of OVERRIDING_VARIABLES) assert.equal(child[name], '', name);
    assert.equal(env.CONVEX_DEPLOY_KEY, 'prod:secret');   // the caller's environment is not changed
  });

  it('the script exits non-zero before any Convex call when the target is a cloud deployment', () => {
    for (const env of [{ CONVEX_DEPLOYMENT: 'dev:happy-otter-123' }, { CONVEX_DEPLOYMENT: 'anonymous:anonymous-agent', CONVEX_DEPLOY_KEY: 'x' }]) {
      const run = spawnSync(process.execPath, [script], { env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env }, encoding: 'utf8' });
      assert.equal(run.status, 1);
      assert.match(run.stderr, /e2e-prepare refused/);
      assert.doesNotMatch(`${run.stdout}${run.stderr}`, /Successfully set|prepared for e2e/);
    }
  });
});

describe('the test-only invite open secret', () => {
  it('is visibly a test value, long enough to count, and the same one the e2e web server passes', () => {
    assert.match(E2E_INVITE_OPEN_SECRET, /^test-only-/);
    assert.ok(E2E_INVITE_OPEN_SECRET.length >= 32);
    const config = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../apps/web/playwright.config.ts'), 'utf8');
    assert.ok(config.includes(`INVITE_OPEN_SECRET: '${E2E_INVITE_OPEN_SECRET}'`));
    // The backend knows the value too, and counts with it only on a loopback deployment.
    const invites = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../convex/authz/invites.ts'), 'utf8');
    assert.ok(invites.includes(`PUBLIC_TEST_OPEN_SECRET = "${E2E_INVITE_OPEN_SECRET}"`));
  });
});
