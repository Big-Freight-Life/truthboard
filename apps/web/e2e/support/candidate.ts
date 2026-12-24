import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';

export const E2E_SUBJECT = 'e2e-candidate';
const repoRoot = path.resolve(__dirname, '../../../..');

/** Runs one e2e seed function (`authz/e2eSeed:*`, internal, local deployment only) through the Convex CLI. */
export function runSeed(name: 'seedCandidate' | 'seedCompany' | 'seedOperator' | 'seedTeammate' | 'allowCandidateForJob' | 'seedAccountSecurity', args: Record<string, unknown>) {
  execFileSync('npx', ['convex', 'run', `authz/e2eSeed:${name}`, JSON.stringify(args)], { cwd: repoRoot, stdio: ['ignore', 'ignore', 'inherit'] });
}

/** Runs an e2e seed that returns data, and parses the JSON result the Convex CLI prints. Local deployment only. */
export function runSeedJson<T>(name: 'isolateInstanceFixture' | 'restoreCompanies' | 'endMaintenance' | 'clearPolicies' | 'resetInstanceToMultiple' | 'clearRatings' | 'pauseRatings' | 'clearJudgment' | 'clearAgent', args: unknown): T {
  const out = execFileSync('npx', ['convex', 'run', `authz/e2eSeed:${name}`, JSON.stringify(args)], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  return JSON.parse(out) as T;
}

/** Resets the local e2e candidate to a known state (receipts stand in for the T1 proposer). Local deployment only. */
export function seedCandidate(scenario: 'default' | 'full' | 'empty' | 'new' | 'activity' = 'default', subject = E2E_SUBJECT) {
  runSeed('seedCandidate', { subject, scenario });
}

export async function signInAsCandidate(page: Page, subject = E2E_SUBJECT) {
  const response = await page.request.post('/api/test-session', { data: { subject } });
  expect(response.ok()).toBe(true);
}
