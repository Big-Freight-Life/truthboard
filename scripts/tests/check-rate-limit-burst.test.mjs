import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBurst } from '../ci/check-rate-limit-burst.mjs';

test('(RL1) a burst that grants exactly the capacity and then refuses passes', () => {
  assert.deepEqual(checkBurst({ granted: 10, refused: 30, failed: 0, afterwards: false }, 10, 40), []);
  assert.deepEqual(checkBurst({ granted: 10, refused: 28, failed: 2, afterwards: false }, 10, 40), []);
});

test('(RL1) an overspent, underspent, miscounted or still-open burst fails', () => {
  const cases = {
    overspent: { granted: 11, refused: 29, failed: 0, afterwards: false },
    underspent: { granted: 9, refused: 31, failed: 0, afterwards: false },
    miscounted: { granted: 10, refused: 20, failed: 0, afterwards: false },
    'still open': { granted: 10, refused: 30, failed: 0, afterwards: true },
    malformed: { granted: '10', refused: 30, failed: 0, afterwards: false },
    missing: null,
  };
  for (const [name, result] of Object.entries(cases)) assert.ok(checkBurst(result, 10, 40).length >= 1, name);
});
