import { type AssistantConfig, type AssistantKey, type AssistantTest, type TestQuality } from "./agent-config";

/**
 * AG1: the simulated assistant and the test run, kept out of the core index on purpose (like JM1's simulated judge).
 * Only the Agent's test gate (convex/authz/agent.ts, through `@truthboard/core/simulated-assistant`) and tests may use
 * it, so no recruiter or candidate path can answer with it in place of a real model; an import-boundary rule refuses
 * it anywhere else. Deterministic; no model is called. TODO(a text-generation provider slice): live runs.
 */

/** What the assistant would suggest for this input under this configuration. Simulated: no model is called. */
export function simulateAssistant(assistant: AssistantKey, input: string, config: AssistantConfig): string {
  return notBuilt(assistant, input, config);
}

export type TestResult = {
  starter: boolean;
  /** Position among the starters, or among the operator's own tests. */
  index: number;
  name: string;
  input: string;
  output: string;
  checks: { quality: TestQuality; pass: boolean }[];
  pass: boolean;
};
export type TestRun = { results: TestResult[]; passed: number; total: number; startersPassed: number; startersTotal: number; allPass: boolean };
/**
 * Every starter test and then the operator's own (null: a stored test that no longer passes the checks, which counts
 * as failed), run against the configuration. Publishing needs `allPass`: every test passing, starters included.
 */
export function runAssistantTests(assistant: AssistantKey, own: readonly (AssistantTest | null)[], config: AssistantConfig): TestRun {
  return notBuilt(assistant, own, config);
}

function notBuilt(..._args: unknown[]): never {
  throw new Error("AG1: not built yet");
}
