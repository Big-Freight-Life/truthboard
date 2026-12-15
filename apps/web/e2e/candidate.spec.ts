import { expect, test } from '@playwright/test';
import { seedCandidate, signInAsCandidate } from './support/candidate';

test('candidate evidence route shows the signed-out gate with keyboard-visible focus', async ({ page }) => {
  await page.goto('/candidate');
  await expect(page).toHaveTitle('Truthboard · Sign in');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await expect(page.locator(':focus-visible')).toHaveCount(1);
});

test.describe('candidate workspace (stand-in candidate session, seeded receipts)', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }, info) => {
    seedCandidate(info.title.includes('limit') ? 'full' : 'default');
    await signInAsCandidate(page);
    await page.goto('/candidate');
    await expect(page.getByRole('heading', { name: 'Your evidence' })).toBeVisible();
  });

  test('adds a public link and shows pending ingestion', async ({ page }) => {
    await page.getByRole('button', { name: 'Add evidence' }).click();
    await page.getByLabel('Public link').fill('https://example.test/project');
    await page.getByRole('button', { name: 'Add link' }).click();
    await expect(page.getByRole('status')).toContainText('Link added');
    // The page fetch runs in the background and may already have settled (the host does not resolve), so any status is valid.
    await expect(page.getByRole('heading', { name: 'Public link', level: 4 })).toHaveCount(2);
    await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Public link', level: 4 }) }).filter({ hasText: /Pending|Failed|Unreadable/ })).toHaveCount(1);
  });

  test('uploads a Markdown file through the authorized upload flow', async ({ page }) => {
    await page.getByRole('button', { name: 'Add evidence' }).click();
    await page.getByLabel('Plain text or Markdown file').setInputFiles({ name: 'work.md', mimeType: 'text/markdown', buffer: Buffer.from('# Project\n\nDocumented a useful change.') });
    await expect(page.getByRole('status')).toContainText(/File added|being read/i);
    await expect(page.getByText('work.md')).toBeVisible();
  });

  test('deletes an upload that fails the safety check and never reads it', async ({ page }) => {
    await page.getByRole('button', { name: 'Add evidence' }).click();
    // The EICAR test string: every scanner, including the local fake, reports it as infected. It is not malware.
    const eicar = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
    await page.getByLabel('Plain text or Markdown file').setInputFiles({ name: 'flagged.md', mimeType: 'text/markdown', buffer: Buffer.from(eicar) });
    await expect(page.getByText('flagged.md')).toBeVisible();
    await expect(page.getByText('This file did not pass the safety check and was deleted.')).toBeVisible();
  });

  test('approves the exact preview and displays server approval capacity', async ({ page }) => {
    await expect(page.getByText(/\d+ of \d+ approved/)).toBeVisible();
    await page.getByRole('button', { name: 'Review and approve' }).first().click();
    await expect(page.getByRole('heading', { name: 'What recruiters see' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Recruiter preview' })).toBeVisible();
    await page.getByRole('button', { name: 'Approve and share' }).click();
    await expect(page.getByRole('status')).toContainText('approved and shared');
  });

  test('edits a claim and excerpt selection, then previews the new version', async ({ page }) => {
    await page.getByRole('button', { name: 'Edit' }).first().click();
    const claim = page.getByLabel('Claim');
    await claim.fill('A revised evidence claim');
    await page.getByRole('button', { name: 'Save and review' }).click();
    await expect(page.getByRole('heading', { name: 'A revised evidence claim' })).toBeVisible();
    await expect(page.getByText('Version 2')).toBeVisible();
    // The new version has no citation validation yet (no judgment client runs here), so it cannot be approved.
    await expect(page.getByText('awaiting server validation')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve and share' })).toBeDisabled();
  });

  test('shows why a revised receipt is not validated and offers a re-check', async ({ page }) => {
    await page.getByRole('button', { name: 'Edit' }).first().click();
    await page.getByLabel('Claim').fill('A claim waiting for its check');
    await page.getByRole('button', { name: 'Save and review' }).click();
    await expect(page.getByText('Version 2')).toBeVisible();
    await page.getByRole('button', { name: 'My evidence' }).click();
    // No judgment client runs in e2e, so the server records the check as unavailable for this version.
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'A claim waiting for its check' }) });
    await expect(card.getByText(/couldn.t check this evidence right now/)).toBeVisible();
    await expect(card.getByRole('button', { name: 'Review and approve' })).toBeDisabled();
    await card.getByRole('button', { name: 'Check again' }).click();
    await expect(page.locator('#candidate-feedback')).toContainText('Try again in a minute');
  });

  test('withdraws an approved receipt', async ({ page }) => {
    await page.getByRole('button', { name: 'Withdraw' }).first().click();
    await expect(page.getByRole('status')).toContainText('withdrawn');
  });

  test('disables approval at the server-reported limit', async ({ page }) => {
    await expect(page.getByText('12 of 12 approved')).toBeVisible();
    const review = page.getByRole('button', { name: 'Review and approve' });
    await expect(review).toHaveCount(1);
    await expect(review).toBeDisabled();
  });

  test('keeps keyboard focus visible and the 390px layout within the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus-visible')).toHaveCount(1);
    expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole('button', { name: 'Preview as recruiter' }).click();
    await page.getByRole('button', { name: 'My scores' }).click();
    expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
    await expect(page.getByRole('link', { name: 'Ask for a review' })).toHaveAttribute('href', '/candidate/settings/data');
  });
});
