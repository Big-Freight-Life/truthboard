import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';

export const E2E_SUBJECT = 'e2e-candidate';
const repoRoot = path.resolve(__dirname, '../../../..');

/** Resets the local e2e candidate to a known state (receipts stand in for the T1 proposer). Local deployment only. */
export function seedCandidate(scenario: 'default' | 'full' | 'empty' = 'default') {
  execFileSync('npx', ['convex', 'run', 'authz/e2eSeed:seedCandidate', JSON.stringify({ subject: E2E_SUBJECT, scenario })], { cwd: repoRoot, stdio: ['ignore', 'ignore', 'inherit'] });
}

export async function signInAsCandidate(page: Page) {
  const response = await page.request.post('/api/test-session', { data: { subject: E2E_SUBJECT } });
  expect(response.ok()).toBe(true);
}
