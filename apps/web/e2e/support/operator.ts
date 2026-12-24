import { expect, type Page } from '@playwright/test';
import { runSeed, runSeedJson } from './candidate';

/** An operator and two fixture companies (local deployment only). The instance setting is never changed. */
export function seedOperator(subject: string) {
  runSeed('seedOperator', { subject });
}

export async function signInAsOperator(page: Page, subject: string) {
  const response = await page.request.post('/api/test-session', { data: { subject } });
  expect(response.ok()).toBe(true);
}

type Changed = { id: string; status: string }[];

/**
 * (IN1) Leaves Instance Fixture One as the only company that counts, by rejecting the rest, so the instance can switch
 * to single company. Returns what it changed, for `restoreCompanies`. Run only after every other spec (its own project).
 */
export const isolateInstanceFixture = () => runSeedJson<{ changed: Changed }>('isolateInstanceFixture', {}).changed;
export const restoreCompanies = (changed: Changed) => runSeedJson<{ restored: number }>('restoreCompanies', { changed });
/** (WS1) Ends maintenance if a failed run left it on (local deployment only). */
export const endMaintenance = () => runSeedJson<{ changed: boolean }>('endMaintenance', {});
/** (RC1) Removes every policy version, acceptance and GPC record (local deployment only). */
export const clearPolicies = () => runSeedJson<{ removed: number }>('clearPolicies', {});
/** Puts the instance back to multiple companies (local deployment only): the switch-to-single spec's cleanup. */
export const resetInstanceToMultiple = () => runSeedJson<{ changed: boolean }>('resetInstanceToMultiple', {});
/** (CP1) No state with AI ratings on and no pause, as on a new instance (local deployment only). */
export const clearRatings = () => runSeedJson<{ removed: number }>('clearRatings', {});
/** (CP1) Pauses AI ratings as JM1's publish will once it exists (local deployment only). */
export const pauseRatings = () => runSeedJson<{ paused: boolean }>('pauseRatings', {});
/** (JM1) The Judgment model's code defaults, v1 live, no draft and no examples (local deployment only). */
export const clearJudgment = () => runSeedJson<{ removed: number }>('clearJudgment', {});
/** (AG1) Every assistant at its shipped defaults, v1 live, no draft, own tests, gathering settings or runs (local deployment only). */
export const clearAgent = () => runSeedJson<{ removed: number }>('clearAgent', {});
