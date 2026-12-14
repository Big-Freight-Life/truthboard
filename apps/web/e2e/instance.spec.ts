import { expect, test, type Page } from '@playwright/test';
import { seedOperator, signInAsOperator } from './support/operator';

/**
 * IN1: the operator's Instance page, the public status page and the landing. The e2e specs share one local deployment
 * and run in parallel, and every other spec expects a multiple-company instance, so these tests never switch the mode:
 * single-company behaviour is covered by convex/authz/instanceMode.test.ts against the server.
 */
const MONEY = /pric|pilot|billing|invoice/i;
const NOT_NEUTRAL = /Truthboard staff|Contact Truthboard|Truthboard operator/;

async function openInstance(page: Page, subject: string) {
  seedOperator(subject);
  await signInAsOperator(page, subject);
  await page.goto('/operator/instance');
  await expect(page).toHaveTitle('Truthboard · Operator · Instance');
}

test.describe('instance and company mode (IN1)', () => {
  test('the Instance page shows the mode, and Single is unavailable with two or more companies', async ({ page }) => {
    await openInstance(page, 'e2e-op-mode');
    await expect(page.getByRole('heading', { name: 'Companies on this instance' })).toBeVisible();
    const single = page.getByRole('radio', { name: /Single company \(usual for a new instance\)/ });
    await expect(single).toBeDisabled();
    await expect(page.getByRole('radio', { name: /Multiple companies/ })).toBeChecked();
    await expect(page.locator('#inst-single-why')).toHaveText(/^Single company needs one company or none\. There are \d+ companies here now, and switching never removes one\.$/);
    await expect(single).toHaveAttribute('aria-describedby', 'inst-single-why');
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await expect(page.getByRole('navigation', { name: 'Operator' }).getByRole('link', { name: 'Companies' })).toBeVisible();
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(MONEY);
    expect(text).not.toMatch(NOT_NEUTRAL);
  });

  test('an incident posted on the Instance page appears on the public status page, and resolving it is shown there', async ({ page, browser }) => {
    await openInstance(page, 'e2e-op-incident');
    const title = `Slow evidence processing ${Date.now()}`;
    await page.getByLabel('Title', { exact: true }).fill(title);
    await page.getByRole('combobox', { name: /^Affected/ }).selectOption('evidence_processing');
    await page.getByRole('combobox', { name: /^Status/ }).selectOption('identified');
    await page.getByLabel(/Details/).fill('Uploads are queued; nothing is lost.');
    await page.getByRole('button', { name: 'Post incident' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Posted to the status page.' })).toBeVisible();

    // The status page is public: a visitor with no session reads it.
    const visitor = await browser.newPage();
    await visitor.goto('/status');
    await expect(visitor).toHaveTitle('Truthboard · System status');
    await expect(visitor.getByRole('heading', { name: `${title} · Evidence processing` })).toBeVisible();
    await expect(visitor.getByRole('listitem').filter({ hasText: title }).getByText('Identified: Uploads are queued; nothing is lost.')).toBeVisible();

    await page.getByRole('listitem').filter({ hasText: title }).getByRole('button', { name: 'Resolve' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: title }).getByText('Resolved')).toBeVisible();
    await visitor.reload();
    await expect(visitor.getByRole('listitem').filter({ hasText: title }).getByText(/^Resolved: Uploads are queued/)).toBeVisible();
    await visitor.close();
  });

  test('an invalid incident is refused with the server’s reason', async ({ page }) => {
    await openInstance(page, 'e2e-op-invalid');
    await page.getByLabel('Title', { exact: true }).fill('   ');
    await page.getByRole('button', { name: 'Post incident' }).click();
    await expect(page.locator('#inc-error')).toHaveText('Give the incident a title.');
  });

  test('subprocessor notices are shown with sending off: nothing is stored or sent', async ({ page }) => {
    await openInstance(page, 'e2e-op-subproc');
    const section = page.getByRole('region', { name: 'Subprocessor notices' });
    await expect(section.getByText('Announcements are sent once notifications are added to this Truthboard. Nothing is stored or sent yet.')).toBeVisible();
    await expect(section.getByLabel('Announce a change')).toBeDisabled();
    await expect(section.getByRole('button', { name: 'Announce change' })).toBeDisabled();
  });

  test('without an operator session the Instance page stays closed', async ({ page }) => {
    await page.goto('/operator/instance');
    await expect(page.getByRole('heading', { name: 'Operator session required' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Companies on this instance' })).toHaveCount(0);
  });

  test('the landing still offers company setup on a multiple-company instance, and links the status page', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Set up your company')).toBeVisible();
    await expect(page.getByText(/This Truthboard is run for/)).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Footer' }).getByRole('link', { name: 'Status' })).toHaveAttribute('href', '/status');
  });
});
