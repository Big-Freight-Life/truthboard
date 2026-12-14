import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';

const repoRoot = path.resolve(__dirname, '../../../..');

export type CompanyScenario = 'newcomer' | 'admin' | 'needs-info' | 'invitee' | 'unverified';

/** Resets one recruiter's company state (local deployment only). Each test uses its own subject and domain. */
export function seedCompany(scenario: CompanyScenario, subject: string, email: string, domain: string) {
  execFileSync('npx', ['convex', 'run', 'authz/e2eSeed:seedCompany', JSON.stringify({ subject, email, domain, scenario })], { cwd: repoRoot, stdio: ['ignore', 'ignore', 'inherit'] });
}

/** Signs in through the stand-in with a provider-verified work email. */
export async function signInAsRecruiter(page: Page, subject: string, email: string) {
  const response = await page.request.post('/api/test-session', { data: { subject, email } });
  expect(response.ok()).toBe(true);
}
