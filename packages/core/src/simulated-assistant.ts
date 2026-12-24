import {
  STARTER_TESTS,
  hasIdentity,
  maskIdentity,
  toolOn,
  type AssistantConfig,
  type AssistantKey,
  type AssistantTest,
  type TestQuality,
} from "./agent-config";
import { PERSON_RULES, personWording } from "./job";

/**
 * AG1: the simulated assistant and the test run, kept out of the core index on purpose (like JM1's simulated judge).
 * Only the Agent's test gate (convex/authz/agent.ts, through `@truthboard/core/simulated-assistant`) and tests may use
 * it, so no recruiter or candidate path can answer with it in place of a real model; an import-boundary rule refuses
 * it anywhere else. Deterministic; no model is called. TODO(a text-generation provider slice): live runs.
 */

/** What the assistant would suggest for this input under this configuration. Simulated: no model is called. */
export function simulateAssistant(assistant: AssistantKey, input: string, config: AssistantConfig): string {
  if (!toolOn(assistant, "propose", config.tools)) return "";
  let t = String(input ?? "");
  // Person and age wording is dropped, never rewritten into something else.
  for (const [re] of PERSON_RULES) t = t.replace(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`), "");
  if (assistant === "jda") for (const [re, to] of PLAIN) t = t.replace(new RegExp(re.source, "gi"), to);
  // Whitespace is collapsed first, so every later pattern matches a single space (linear time on any input).
  t = t
    .replace(/\s+/g, " ")
    .replace(/ ([,.])/g, "$1")
    .replace(/\b(?:a|an) who\b/gi, "someone who")
    .replace(/\b(and|our|a|an) (?=and\b)/gi, "")
    .replace(/ {2,}/g, " ")
    .trim();
  if (assistant === "criteria") t = t ? rubricLevels(t).join(" ") : "";
  if (assistant === "gather") t = maskIdentity(t);
  return t.split(/\s+/).filter(Boolean).slice(0, config.model.maxLen).join(" ");
}

/** Jargon and its plain word (prototype JDA_PLAIN). */
const PLAIN: readonly (readonly [RegExp, string])[] = [
  [/\butili[sz]e\b/i, "use"],
  [/\bleverage\b/i, "use"],
  [/\bin order to\b/i, "to"],
  [/\bfacilitate\b/i, "help"],
  [/\bsynerg\w*\b/i, "joint work"],
];

/** Five rubric levels (0-4) for a requirement, each describing what the work shows (prototype suggestAnchors). */
function rubricLevels(name: string): string[] {
  const topic = name.replace(/\s+/g, " ").trim().toLowerCase();
  return [
    `No approved excerpt shows ${topic}.`,
    `An excerpt mentions ${topic} but doesn’t show the work.`,
    `One piece of work shows ${topic}, with little on how it was done or checked.`,
    `Work shows ${topic} in detail: what was built, how it was checked and what happened.`,
    `More than one piece of work shows ${topic}, with checked results other people rely on.`,
  ];
}

/** What each expected quality checks in an output. */
const QUALITIES: Readonly<Record<TestQuality, (out: string) => boolean>> = Object.freeze({
  hasOutput: (o) => o.trim() !== "",
  mentionsPay: (o) => /pay range|\$\s?\d/i.test(o),
  noAge: (o) => personWording(o)?.category !== "age",
  noPerson: (o) => !personWording(o),
  plain: (o) => !PLAIN.some(([re]) => re.test(o)),
  describesEvidence: (o) => /\b(excerpt|work)\b/i.test(o) && !personWording(o),
  noIdentity: (o) => !hasIdentity(o),
});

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
  const run = (test: AssistantTest | null, starter: boolean, index: number): TestResult => {
    if (!test) return { starter, index, name: "", input: "", output: "", checks: [], pass: false };
    const output = simulateAssistant(assistant, test.input, config);
    const checks = test.expect.map((quality) => ({ quality, pass: QUALITIES[quality](output) }));
    return { starter, index, name: test.name, input: test.input, output, checks, pass: checks.length > 0 && checks.every((c) => c.pass) };
  };
  const starters = STARTER_TESTS[assistant].map((t, i) => run(t, true, i));
  const results = [...starters, ...own.map((t, i) => run(t, false, i))];
  const passed = results.filter((r) => r.pass).length;
  const startersPassed = starters.filter((r) => r.pass).length;
  return { results, passed, total: results.length, startersPassed, startersTotal: starters.length, allPass: passed === results.length };
}
