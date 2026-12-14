import { expect, type Page } from '@playwright/test';
import { runSeed } from './candidate';

/** An operator and two fixture companies (local deployment only). The instance setting is never changed. */
export function seedOperator(subject: string) {
  runSeed('seedOperator', { subject });
}

export async function signInAsOperator(page: Page, subject: string) {
  const response = await page.request.post('/api/test-session', { data: { subject } });
  expect(response.ok()).toBe(true);
}
