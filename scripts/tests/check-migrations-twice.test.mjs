import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTwice } from '../ci/check-migrations-twice.mjs';

const r = (migrationId, skipped, changed) => ({ migrationId, skipped, batches: skipped ? 0 : 1, changed });

test('(SC1) a clean twice-run passes', () => {
  assert.deepEqual(checkTwice([r('a', false, 3), r('b', false, 0)], [r('a', false, 3), r('b', false, 0)], [r('a', true, 0), r('b', true, 0)], [r('a', false, 0), r('b', false, 0)]), []);
});

test('(SC1) a twice-run that is not idempotent, re-runs, mispredicts or drifts fails', () => {
  const ok = { dry: [r('a', false, 2)], first: [r('a', false, 2)], second: [r('a', true, 0)], after: [r('a', false, 0)] };
  const cases = {
    'not idempotent': { ...ok, after: [r('a', false, 1)] },
    'second run ran again': { ...ok, second: [r('a', false, 0)] },
    'second run changed rows': { ...ok, second: [r('a', true, 1)] },
    'dry run mispredicted': { ...ok, dry: [r('a', false, 1)] },
    'first run skipped': { ...ok, first: [r('a', true, 0)] },
    'different migrations': { ...ok, after: [r('b', false, 0)] },
    'dry run after skipped': { ...ok, after: [r('a', true, 0)] },
    'not a list': { ...ok, second: { migrationId: 'a' } },
  };
  for (const [name, c] of Object.entries(cases)) assert.ok(checkTwice(c.dry, c.first, c.second, c.after).length >= 1, name);
});

test('(SC1 follow-up) a twice-run of nothing, or one that changed nothing, fails', () => {
  assert.ok(checkTwice([], [], [], []).some((p) => p.includes('no migration ran')));
  assert.ok(checkTwice([r('a', false, 0)], [r('a', false, 0)], [r('a', true, 0)], [r('a', false, 0)]).some((p) => p.includes('changed nothing')));
});

test('(IN1) a production migration finished by an earlier run on the same deployment may be skipped; the smoke one still runs', () => {
  const smoke = 'z-smoke';
  assert.deepEqual(checkTwice([r('a', false, 0), r(smoke, false, 3)], [r('a', true, 0), r(smoke, false, 3)], [r('a', true, 0), r(smoke, true, 0)], [r('a', false, 0), r(smoke, false, 0)]), []);
  assert.ok(checkTwice([r('a', false, 2), r(smoke, false, 3)], [r('a', true, 0), r(smoke, false, 3)], [r('a', true, 0), r(smoke, true, 0)], [r('a', false, 0), r(smoke, false, 0)]).some((p) => p.includes('skipped with work left to do')));
});
