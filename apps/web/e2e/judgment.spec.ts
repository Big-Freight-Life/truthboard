import { expect, test } from '@playwright/test';
import { clearJudgment, clearRatings, seedOperator, signInAsOperator } from './support/operator';

/**
 * JM1: the Judgment model page, end to end. A change pauses AI ratings everywhere, so this spec runs alone, after the
 * AI ratings spec (its own Playwright project), and starts and ends with the code defaults and no pause.
 * The server refuses a threshold outside the bounds and saves one inside (pausing AI ratings); an operator drafts,
 * compares and publishes a new question set with a note; and an evaluation example is refused until it is marked
 * synthetic. The page has no key field.
 */
test('an operator changes thresholds within bounds, publishes a question set with a note, and adds a synthetic example', async ({ page }) => {
  clearJudgment();
  clearRatings();
  seedOperator('e2e-judgment-op');
  try {
    await signInAsOperator(page, 'e2e-judgment-op');
    await page.goto('/operator/judgment');
    await expect(page).toHaveTitle('Truthboard · Operator · Judgment model');
    await expect(page.locator('#jm-key')).toHaveText('Its key is read from the server environment. It’s never entered here.');
    await expect(page.locator('[data-provider=gemini]')).toContainText('Not available yet');
    await expect(page.locator('input[type=password], input[name*=key i]')).toHaveCount(0);
    await expect(page.locator('#jm-paused')).toHaveCount(0);

    const thresholds = page.locator('#jm-thresholds');
    await thresholds.getByLabel('Yes above').fill('0.95');
    await thresholds.getByRole('button', { name: 'Save thresholds' }).click();
    await expect(thresholds.getByRole('alert')).toHaveText('Yes must be from 0.60 to 0.90.');
    await thresholds.getByLabel('Yes above').fill('0.80');
    await thresholds.getByRole('button', { name: 'Save thresholds' }).click();
    await expect(page.locator('#jm-paused')).toBeVisible();
    await expect(thresholds.getByLabel('Yes above')).toHaveValue('0.80');

    await page.getByRole('button', { name: 'Draft a new version' }).click();
    const draft = page.locator('#jm-draft');
    await expect(draft.getByRole('heading', { name: 'Draft: question set v2' })).toBeVisible();
    await draft.locator('textarea[name=q-ranksPerson]').fill('Does the line rank a person above others?');
    await draft.getByRole('button', { name: 'Save draft' }).click();
    const publish = page.locator('#jm-publish');
    await expect(publish.locator('.jm-diff')).toContainText('ranksPerson');
    await expect(publish.locator('.jm-diff ins')).toHaveText('person above others?');
    await publish.getByRole('button', { name: 'Publish v2' }).click();
    await expect(publish.getByRole('alert')).toHaveText('Add a note on why this is changing.');
    await publish.getByLabel('Change note').fill('Clearer ranking question.');
    await publish.getByRole('button', { name: 'Publish v2' }).click();
    await expect(page.locator('#jm-versions [data-version="2"]')).toContainText('Live');
    await expect(page.locator('#jm-versions [data-version="2"]')).toContainText('Clearer ranking question.');
    await expect(page.locator('[data-question=ranksPerson]')).toContainText('Does the line rank a person above others?');

    const example = page.locator('#jm-example');
    await example.getByLabel('Question').selectOption('ranksPerson');
    await example.getByLabel('Synthetic input').fill('Ranks this applicant above the rest.');
    await example.getByRole('button', { name: 'Add example' }).click();
    await expect(example.getByRole('alert')).toHaveText('Confirm the example is made up: synthetic examples only.');
    await example.getByLabel(/This example is made up/).check();
    await example.getByRole('button', { name: 'Add example' }).click();
    await expect(page.locator('tr[data-example=own]')).toContainText('Ranks this applicant above the rest.');
    await expect(page.locator('#jm-eval-summary')).toHaveText('On the live set: Starter examples: 22 of 22 pass (all must pass). Your examples: 1 of 1 pass (100%; target 90%). Meets the target.');
  } finally {
    clearJudgment();
    clearRatings();
  }
});
