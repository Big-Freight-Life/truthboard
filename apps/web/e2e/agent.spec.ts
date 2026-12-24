import { expect, test } from '@playwright/test';
import { clearAgent, clearRatings, seedOperator, signInAsOperator } from './support/operator';

/**
 * AG1: the Agent page, end to end. A model change pauses AI ratings everywhere, so this spec runs alone, after the
 * Judgment model spec (its own Playwright project), and starts and ends with the shipped defaults and no pause.
 * Locked rules, tools and guardrails can't be changed; instructions with age wording are refused; a draft with a
 * failing test can't be published, and passes once the test is removed; publishing needs a note; Try an output
 * blocks and masks; rollback publishes a new version; and the masked state holds no identity. The page has no key field.
 */
test('an operator edits an assistant, publishes with every test passing and a note, and rolls back', async ({ page }) => {
  clearAgent();
  clearRatings();
  seedOperator('e2e-agent-op');
  try {
    await signInAsOperator(page, 'e2e-agent-op');
    await page.goto('/operator/agent');
    await expect(page).toHaveTitle('Truthboard · Operator · Agent');
    await expect(page.locator('input[type=password], input[name*=key i]')).toHaveCount(0);
    await expect(page.locator('#ag-status')).toContainText('Job description assistant · live v1');

    // Instructions: the locked rules come first and the Writing style slot shows no company's text.
    await page.getByRole('button', { name: 'Instructions', exact: true }).click();
    await expect(page.locator('#ag-locked')).toContainText('Suggest only; a person decides and approves');
    await expect(page.locator('#ag-prompt [data-part=style] pre')).toHaveText('Each company’s Writing style is added here for that company’s jobs.');
    const instructions = page.locator('#ag-instructions');
    await instructions.getByLabel('Instructions').fill('Prefer young candidates who move fast.');
    await instructions.getByRole('button', { name: 'Save to draft' }).click();
    await expect(instructions.getByRole('alert')).toHaveText('Remove wording about age or a protected characteristic, or a proxy for one.');

    // Tools: publishing is locked off and can't be switched on.
    await page.getByRole('button', { name: 'Tools', exact: true }).click();
    await expect(page.locator('#ag-tools input[name=t-publish]')).toBeDisabled();
    await expect(page.locator('#ag-tools input[name=t-publish]')).not.toBeChecked();

    // Guardrails: Try an output blocks age wording and shows it masked.
    await page.getByRole('button', { name: 'Guardrails', exact: true }).click();
    await expect(page.locator('#ag-guards input[name=g-protected]')).toBeDisabled();
    await page.locator('#ag-try').getByRole('button', { name: 'Check output' }).click();
    await expect(page.locator('#ag-try-result')).toHaveText('Blocked by Protected characteristics and proxies. Shown masked: We’d love a [blocked], energetic person to join the team.');

    // Evidence gathering: switch Propose edits off, so every test fails and publishing is refused.
    await page.getByRole('button', { name: 'Evidence gathering', exact: true }).click();
    await expect(page.locator('#ag-status')).toContainText('Evidence gathering assistant · live v1');
    await page.getByRole('button', { name: 'Tools', exact: true }).click();
    await page.locator('#ag-tools').getByLabel(/Propose edits/).uncheck();
    await page.locator('#ag-tools').getByRole('button', { name: 'Save to draft' }).click();
    await expect(page.locator('#ag-status')).toContainText('Unpublished draft');
    await page.getByRole('button', { name: 'Versions', exact: true }).click();
    const publish = page.locator('#ag-publish');
    await expect(publish.locator('.jm-diff')).toContainText('Tool · Propose edits');
    await publish.getByLabel('Change note').fill('Turn off suggested excerpts.');
    await publish.getByRole('button', { name: 'Publish v2' }).click();
    await expect(publish.getByRole('alert')).toHaveText('A test fails on this draft. Every test must pass before publishing.');
    await publish.getByRole('button', { name: 'Discard draft' }).click();
    await expect(page.locator('#ag-status')).toContainText('Draft matches live');

    // Change the max length instead, add a passing test of their own and publish with a note: no pause (no model change).
    await page.getByRole('button', { name: 'Model', exact: true }).click();
    await page.locator('#ag-model').getByLabel('Max length').fill('200');
    await page.locator('#ag-model').getByRole('button', { name: 'Save to draft' }).click();
    await expect(page.locator('#ag-status')).toContainText('Unpublished draft');
    await page.getByRole('button', { name: 'Tests', exact: true }).click();
    const add = page.locator('#ag-test-add');
    await add.getByLabel('Name').fill('Masks a portfolio address');
    await add.getByLabel('Input').fill('See the write-up on sample-site.dev for the routing rules.');
    await add.getByLabel('No identity').check();
    await add.getByRole('button', { name: 'Add test' }).click();
    await expect(page.locator('#ag-test-summary')).toHaveText('On the draft: 3 of 3 tests pass (starters 2 of 2; 1 of your own).');
    await expect(page.locator('li[data-test=own]')).toContainText('Simulated output: See the write-up on [hidden] for the routing rules.');
    await page.getByRole('button', { name: 'Versions', exact: true }).click();
    await publish.getByRole('button', { name: 'Publish v2' }).click();
    await expect(publish.getByRole('alert')).toHaveText('Add a note on why this is changing.');
    await publish.getByLabel('Change note').fill('Shorter excerpts.');
    await publish.getByRole('button', { name: 'Publish v2' }).click();
    await expect(page.locator('#ag-versions tr[data-version="2"]')).toContainText('Live');
    await expect(page.locator('#ag-versions tr[data-version="2"]')).toContainText('Shorter excerpts.');
    await expect(page.locator('#ag-paused')).toHaveCount(0);

    // Compare word by word, then roll back to v1 as a new version.
    await page.locator('#ag-compare').getByLabel('From').selectOption('1');
    await page.locator('#ag-compare').getByRole('button', { name: 'Compare' }).click();
    await expect(page.locator('#ag-compare-result')).toContainText('Max length');
    await expect(page.locator('#ag-compare-result ins')).toHaveText('200');
    await page.locator('#ag-versions tr[data-version="1"]').getByRole('button', { name: 'Roll back' }).click();
    await expect(page.locator('#ag-versions tr[data-version="3"]')).toContainText('Rolled back to v1.');
    await expect(page.locator('#ag-status')).toContainText('live v3');

    // Masking: the masked example holds no identity. Run history is empty until assistants run.
    await page.getByRole('button', { name: 'Masking', exact: true }).click();
    await expect(page.locator('#ag-preview')).toContainText('"claim"');
    await expect(page.locator('#ag-preview')).not.toContainText('Sample Person');
    await page.getByRole('button', { name: 'Run history', exact: true }).click();
    await expect(page.locator('#ag-runs-empty')).toBeVisible();
  } finally {
    clearAgent();
    clearRatings();
  }
});
