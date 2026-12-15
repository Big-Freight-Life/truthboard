/**
 * (B1) For employers wording that depends on the instance. "Who runs Truthboard?": on a single-company instance run
 * for a company (IN1), the answer names that company; otherwise the generic answer from the prototype (employers.js).
 * Operator-neutral either way: it never names who operates the copy.
 */
export const WHO_RUNS_GENERIC = 'Whoever runs a copy. Truthboard is free, open-source software under the Apache License 2.0. If you run your own copy, you operate it and the hiring rules apply to you.';

export function whoRunsAnswer(runForName: string | null): string {
  if (runForName === null) return WHO_RUNS_GENERIC;
  return `This Truthboard is run for ${runForName}. Truthboard is free, open-source software under the Apache License 2.0. If you run your own copy, you operate it and the hiring rules apply to you.`;
}
