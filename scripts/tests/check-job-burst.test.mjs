import test from 'node:test';
import assert from 'node:assert/strict';
import { checkJobBurst } from '../ci/check-job-burst.mjs';

const run = (key, extra = {}) => ({ key, status: 'done', attempts: 1, steps: 3, changed: 3, ...extra });

test('(JOB1) one run per period under concurrent ticks passes, also across an hour', () => {
  assert.deepEqual(checkJobBurst({ ran: 1, skipped: 19, failed: 0, runs: [run('h1')] }, 20, 3), []);
  assert.deepEqual(checkJobBurst({ ran: 1, skipped: 17, failed: 2, runs: [run('h1')] }, 20, 3), []);
  assert.deepEqual(checkJobBurst({ ran: 2, skipped: 18, failed: 0, runs: [run('h1'), run('h2')] }, 20, 3), []);
});

test('(JOB1) a period run twice, a double act, a miscount or a bad record fails', () => {
  const cases = {
    'ran twice, one record': { ran: 2, skipped: 18, failed: 0, runs: [run('h1')] },
    'two records, one period': { ran: 2, skipped: 18, failed: 0, runs: [run('h1'), run('h1')] },
    'acted twice': { ran: 1, skipped: 19, failed: 0, runs: [run('h1', { steps: 6, changed: 6 })] },
    'changes off': { ran: 1, skipped: 19, failed: 0, runs: [run('h1', { changed: 4 })] },
    'reclaimed': { ran: 1, skipped: 19, failed: 0, runs: [run('h1', { attempts: 2 })] },
    'not done': { ran: 1, skipped: 19, failed: 0, runs: [run('h1', { status: 'running' })] },
    'never ran': { ran: 0, skipped: 20, failed: 0, runs: [] },
    'three periods': { ran: 3, skipped: 17, failed: 0, runs: [run('h1'), run('h2'), run('h3')] },
    miscounted: { ran: 1, skipped: 10, failed: 0, runs: [run('h1')] },
    malformed: { ran: 1 },
    missing: null,
  };
  for (const [name, result] of Object.entries(cases)) assert.ok(checkJobBurst(result, 20, 3).length >= 1, name);
});
