import { expect, test, type Page } from '@playwright/test';
import { seedCandidate, signInAsCandidate } from './support/candidate';
import { clearPolicies, seedOperator, signInAsOperator } from './support/operator';
import { seedCompany, signInAsRecruiter } from './support/recruiter';

/**
 * RC1: re-consent, end to end. A published version asks every signed-in person to accept it before they continue, so
 * this spec runs alone, after every other one (its own Playwright project), and removes every policy row before and
 * after. The operator publishes through Instance → Policies; people accept on the policy page the server-side gate shows.
 */
async function publish(page: Page, policy: string, version: string, summary: string) {
  await page.goto('/operator/instance');
  const form = page.getByRole('form', { name: 'Policies' });
  await form.getByLabel('Policy').selectOption({ label: policy });
  await form.getByLabel('Version').fill(version);
  await form.getByLabel('Effective').fill('2027-01-05');
  await form.getByLabel('What changed').fill(summary);
  await form.getByRole('button', { name: 'Publish version' }).click();
  await expect(form.getByRole('status').filter({ hasText: 'Published. People are asked to accept it before they continue.' })).toBeVisible();
}

test('a published policy is accepted before continuing, recorded in Activity, and GPC is recorded once', async ({ page, browser }) => {
  clearPolicies();
  seedOperator('e2e-pol-op');
  seedCandidate('default', 'e2e-pol-candidate');
  seedCompany('approved', 'e2e-pol-admin', 'pat@polfixture.example', 'polfixture.example');
  try {
    await signInAsOperator(page, 'e2e-pol-op');
    // Before any version is published, nobody is asked.
    const candidate = await browser.newPage();
    await candidate.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
    await signInAsCandidate(candidate, 'e2e-pol-candidate');
    await candidate.goto('/candidate/activity');
    await expect(candidate).toHaveTitle(/Activity/);

    await publish(page, 'Privacy notice and candidate terms', '1.1', 'We now keep access logs for two years.');
    const form = page.getByRole('form', { name: 'Policies' });
    await expect(form.getByText('Candidates · v1.1 · effective Jan 5, 2027')).toBeVisible();
    // A version that isn't after the current one is refused with the server's reason.
    await form.getByLabel('Version').fill('1.0');
    await form.getByLabel('Effective').fill('2027-01-05');
    await form.getByLabel('What changed').fill('An older number than the current one.');
    await form.getByRole('button', { name: 'Publish version' }).click();
    await expect(form.getByRole('alert')).toHaveText('Use a version after 1.1.');

    await candidate.goto('/candidate/activity');
    await expect(candidate).toHaveTitle('Truthboard · Policy update');
    await expect(candidate.getByRole('heading', { name: 'We updated the privacy notice and candidate terms' })).toBeVisible();
    await expect(candidate.getByText('Version 1.1, effective Jan 5, 2027. Accept to continue.')).toBeVisible();
    await expect(candidate.getByText('We now keep access logs for two years.')).toBeVisible();
    await expect(candidate.getByRole('button', { name: 'Download my data' })).toBeVisible();
    await expect(candidate.getByRole('button', { name: 'Delete my account' })).toBeDisabled();
    await candidate.getByRole('button', { name: 'Accept and continue' }).click();
    await expect(candidate).toHaveTitle(/Activity/);
    const privacy = candidate.getByRole('region', { name: 'Privacy' });
    await expect(privacy.getByText('Accepted the privacy notice and candidate terms v1.1')).toBeVisible();
    await expect(privacy.getByText('Global Privacy Control signal recorded: opted out of selling and sharing')).toHaveCount(1);
    await candidate.close();

    // Employer terms: an employer user accepts before any employer page.
    await publish(page, 'Employer terms', '2', 'Reveal requests now need a reason.');
    const admin = await browser.newPage();
    await signInAsRecruiter(admin, 'e2e-pol-admin', 'pat@polfixture.example');
    await admin.goto('/recruiter/company');
    await expect(admin).toHaveTitle('Truthboard · Policy update');
    await expect(admin.getByRole('heading', { name: 'We updated the employer terms' })).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Download my data' })).toHaveCount(0);
    await admin.getByRole('button', { name: 'Accept and continue' }).click();
    await expect(admin).not.toHaveTitle('Truthboard · Policy update');
    await expect(admin.getByRole('heading', { level: 1 })).toBeVisible();
    await admin.close();
  } finally {
    clearPolicies();
  }
});
