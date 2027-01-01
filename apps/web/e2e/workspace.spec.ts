import { expect, test } from '@playwright/test';
import { seedCandidate, signInAsCandidate } from './support/candidate';
import { seedOperator, signInAsOperator } from './support/operator';
import { seedCompany, signInAsRecruiter } from './support/recruiter';

/**
 * WS1: the workspace shell. The gate runs on the server before a workspace page renders, so a denied page comes back
 * from the server as Access denied (its code and data never reach the browser), not as a page with a hidden link.
 */
test.describe('the workspace gate', () => {
  test('a Recruiter opening Admin gets Access denied from the server, and the page’s content never arrives', async ({ page }) => {
    seedCompany('member', 'e2e-ws-member', 'riley@ws-member.example', 'ws-member.example');
    await signInAsRecruiter(page, 'e2e-ws-member', 'riley@ws-member.example');
    const response = await page.goto('/recruiter/company');
    const html = await response!.text();
    expect(html).toContain('You don’t have access to this page');
    expect(html).not.toContain('Company profile');
    await expect(page).toHaveTitle('Truthboard · Access denied');
    await expect(page.getByText('Admin needs the Admin role. You’re signed in as a recruiter.')).toBeVisible();
    await expect(page.getByText('An Admin at your company can change your role in Admin → Team.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to your workspace' })).toHaveAttribute('href', '/recruiter');
  });

  test('a candidate opening the operator console is denied by the server, naming their own workspace', async ({ page }) => {
    seedCandidate('default', 'e2e-ws-candidate');
    await signInAsCandidate(page, 'e2e-ws-candidate');
    const response = await page.goto('/operator/instance');
    expect(await response!.text()).not.toContain('Companies on this instance');
    await expect(page).toHaveTitle('Truthboard · Access denied');
    await expect(page.getByText('The Truthboard admin console needs the Operator role. You’re signed in as a candidate.')).toBeVisible();
    await expect(page.getByText('This area is only for the team that runs this Truthboard.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to your workspace' })).toHaveAttribute('href', '/candidate');
  });

  test('a session the server no longer accepts shows Session expired on every workspace page', async ({ context, page }) => {
    // Keep the token parseable so the server reaches signature validation.
    const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
    const rejectedSession = [encode({ alg: 'RS256' }), encode({ sub: 'nobody' }), 'bad-signature'].join('.');
    await context.addCookies(
      ['127.0.0.1', 'localhost'].map((domain) => ({ name: 'tb_stand_in', value: rejectedSession, domain, path: '/' })),
    );
    for (const path of ['/candidate', '/recruiter/company', '/operator']) {
      await page.goto(path);
      await expect(page, path).toHaveTitle('Truthboard · Session expired');
      await expect(page.getByRole('heading', { name: 'Your session has ended' })).toBeVisible();
    }
    // Public pages still open.
    await page.goto('/privacy');
    await expect(page).toHaveTitle('Truthboard · Privacy notice');
  });

  test('Check your email is a plain public page with no resend or sign-up trigger', async ({ page }) => {
    await page.goto('/check-email');
    await expect(page).toHaveTitle('Truthboard · Check your email');
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  });
});

test.describe('operator Home and the shell', () => {
  test('Home is the operator’s landing page, with counts only and a link to each queue', async ({ page }) => {
    seedOperator('e2e-ws-operator');
    await signInAsOperator(page, 'e2e-ws-operator');
    await page.goto('/operator');
    await expect(page).toHaveTitle('Truthboard · Operator · Home');
    const nav = page.getByRole('navigation', { name: 'Operator' });
    await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    const row = page.getByRole('list', { name: 'Queues' }).getByRole('link', { name: /Companies/ });
    await expect(row).toHaveAttribute('href', '/operator/companies');
    await expect(row).toContainText(/\d+ open/);
    await expect(page.getByText(/items? open across 1 queue\./)).toBeVisible();
    await row.click();
    await expect(page).toHaveTitle('Truthboard · Operator · Companies');
    await expect(nav.getByRole('link', { name: 'Companies' })).toHaveAttribute('aria-current', 'page');
  });

  test('the account menu opens, closes on Escape and on an outside click', async ({ page }) => {
    seedOperator('e2e-ws-menu');
    await signInAsOperator(page, 'e2e-ws-menu');
    await page.goto('/operator/instance');
    const button = page.getByRole('button', { name: 'Account menu' });
    await button.click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: 'Help and support' })).toHaveAttribute('href', '/support');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();
    await button.click();
    await page.getByRole('heading', { name: 'Instance', level: 1 }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('the operator and employer workspaces show the desktop-only note on a narrow window; candidate pages don’t', async ({ page }) => {
    seedOperator('e2e-ws-narrow');
    await signInAsOperator(page, 'e2e-ws-narrow');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/operator');
    await expect(page.getByRole('heading', { name: 'Open Truthboard on a computer' })).toBeVisible();
    await expect(page.getByText('The operator workspace is made for a larger screen')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Operator' })).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByRole('heading', { name: 'Open Truthboard on a computer' })).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Operator' })).toBeVisible();

    seedCandidate('default', 'e2e-ws-phone');
    await signInAsCandidate(page, 'e2e-ws-phone');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/candidate/activity');
    await expect(page.getByRole('heading', { name: 'Open Truthboard on a computer' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Candidate navigation' })).toBeVisible();
  });
});

test.describe('Getting started', () => {
  test('an Admin sees the checklist read from the company, dismisses it and brings it back', async ({ page }) => {
    seedCompany('unverified', 'e2e-ws-gs', 'sam@ws-gs.example', 'ws-gs.example');
    await signInAsRecruiter(page, 'e2e-ws-gs', 'sam@ws-gs.example');
    await page.goto('/recruiter/company');
    const list = page.getByRole('region', { name: 'Getting started' });
    await expect(list.getByText('1 of 2 done')).toBeVisible();
    await expect(list.getByRole('link', { name: /Set up the company/ })).toContainText('(done)');
    await expect(list.getByRole('link', { name: 'Verify your domain' })).toBeVisible();
    await expect(list.getByRole('progressbar', { name: 'Setup progress' })).toHaveAttribute('aria-valuenow', '1');
    await list.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByRole('region', { name: 'Getting started' })).toHaveCount(0);
    // Saved on the server for this Admin: it stays hidden on the next visit.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Company profile' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Getting started' })).toHaveCount(0);
  });

  test('Undo brings the checklist back', async ({ page }) => {
    seedCompany('unverified', 'e2e-ws-undo', 'sam@ws-undo.example', 'ws-undo.example');
    await signInAsRecruiter(page, 'e2e-ws-undo', 'sam@ws-undo.example');
    await page.goto('/recruiter/company');
    await page.getByRole('region', { name: 'Getting started' }).getByRole('button', { name: 'Dismiss' }).click();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Getting started' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Getting started' })).toBeVisible();
  });
});
