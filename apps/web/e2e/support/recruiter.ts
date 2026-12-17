import { expect, type Page } from '@playwright/test';
import { runSeed } from './candidate';

export type CompanyScenario = 'newcomer' | 'admin' | 'needs-info' | 'invitee' | 'unverified' | 'approved' | 'member';

/** Resets one recruiter's company state (local deployment only). Each test uses its own subject and domain. */
export function seedCompany(scenario: CompanyScenario, subject: string, email: string, domain: string) {
  runSeed('seedCompany', { subject, email, domain, scenario });
}

/**
 * (AC1) The recruiter's sign-in methods as the identity adapter last reported them, and optionally one more live session
 * on another device. Local deployment only.
 */
export function seedAccountSecurity(subject: string, methods: { twoStep?: boolean; google?: boolean; passkeys?: { id: string; name: string }[]; otherSession?: boolean }) {
  runSeed('seedAccountSecurity', { subject, twoStep: methods.twoStep ?? false, google: methods.google ?? false, passkeys: methods.passkeys ?? [], otherSession: methods.otherSession ?? false });
}

/** Signs in through the stand-in with a provider-verified work email. */
export async function signInAsRecruiter(page: Page, subject: string, email: string) {
  const response = await page.request.post('/api/test-session', { data: { subject, email } });
  expect(response.ok()).toBe(true);
}

/** (Q1) Adds a teammate with this role to the company seeded at `domain` (local deployment only). */
export function seedTeammate(subject: string, email: string, domain: string, role: 'admin' | 'recruiter' | 'hiring_manager') {
  runSeed('seedTeammate', { subject, email, domain, role });
}
