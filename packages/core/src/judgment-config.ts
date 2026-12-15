import { visibleText } from "./consent";
import { personWording } from "./job";

/**
 * JM1: the Judgment model's configuration rules (prototype judgment.js: providers, thresholds, usage limits, the
 * question set draft and publish rule, the synthetic evaluation set). Pure and framework-free: convex/authz enforces
 * them on the server, and the operator page only shows their results.
 *
 * Nothing here reads, holds or names a key. Providers are chosen from an allow-list; the provider's key is read from
 * the server environment by `packages/judgment` only.
 */

// ---------- providers and models ----------

export const JUDGMENT_PROVIDER_IDS = Object.freeze(["jev", "gemini"] as const);
export type JudgmentProviderId = (typeof JUDGMENT_PROVIDER_IDS)[number];
/** Jev's pinned model, the same string as `JEV_MODEL` in packages/judgment (a test there keeps them equal). */
export const JEV_PINNED_MODEL = "jev-1.14.0";
/**
 * The providers and the models each one may run. Gemini Decision 1 is listed but not available until JM2 builds its
 * adapter: it has no models, and choosing it is refused. JM2 makes it available.
 */
export const JUDGMENT_PROVIDERS: Readonly<Record<JudgmentProviderId, { available: boolean; models: readonly string[] }>> = Object.freeze({
  jev: Object.freeze({ available: true, models: Object.freeze([JEV_PINNED_MODEL]) }),
  gemini: Object.freeze({ available: false, models: Object.freeze([] as string[]) }),
});
/** Every model id an operator payload may name (the union of the providers' lists). */
export const JUDGMENT_MODELS: readonly string[] = Object.freeze([...new Set(Object.values(JUDGMENT_PROVIDERS).flatMap((p) => p.models))]);

export type ModelChoiceProblem = "unknown_provider" | "provider_unavailable" | "unknown_model" | "no_change";
/** A provider or model change, and the audit-pause reason it carries: a provider change, else a model change. */
export type ModelChoice = { provider: JudgmentProviderId; model: string; reason: "provider" | "model" } | { problem: ModelChoiceProblem };
export function checkModelChoice(_input: { provider: unknown; model: unknown }, _current: { provider: string; model: string }): ModelChoice {
  return { problem: "unknown_provider" };
}

// ---------- thresholds ----------

/** The guarded bounds (spec 14.3): yes above 0.60-0.90, no below 0.10-0.40. Unsettled between them is always a gap. */
export const THRESHOLD_BOUNDS = Object.freeze({ yes: Object.freeze([0.6, 0.9] as const), no: Object.freeze([0.1, 0.4] as const) });
export type ThresholdProblem = "not_numbers" | "too_precise" | "yes_out_of_bounds" | "no_out_of_bounds";
export type Thresholds = { yes: number; no: number } | { problem: ThresholdProblem };
/** Both must be numbers with at most two decimal places, inside the bounds. (The bounds keep yes above no.) */
export function checkThresholds(_input: { yes: unknown; no: unknown }): Thresholds {
  return { problem: "not_numbers" };
}

// ---------- usage limits ----------

export const USAGE_LIMIT_MAX = 100_000;
export type UsageProblem = "invalid_daily_cap" | "invalid_monthly_budget";
/** The daily request cap (whole number, 1 to 100,000) and the monthly spend cap (whole US dollars, 0 to 100,000). */
export type UsageLimits = { dailyCap: number; monthlyBudget: number } | { problem: UsageProblem };
export function checkUsageLimits(_input: { dailyCap: unknown; monthlyBudget: unknown }): UsageLimits {
  return { problem: "invalid_daily_cap" };
}

/** The settings a new instance runs with until an operator changes one (the code defaults). */
export const JUDGMENT_DEFAULTS = Object.freeze({
  provider: "jev" as JudgmentProviderId,
  model: JEV_PINNED_MODEL,
  yes: 0.7,
  no: 0.3,
  dailyCap: 500,
  monthlyBudget: 200,
});

// ---------- operator text ----------

/**
 * The longest text an operator writes into the Judgment model's settings (question wording, a change note, an
 * example's input), in UTF-16 units: the same count the operator payload guard checks, so anything saved can be shown.
 */
export const CONFIG_TEXT_MAX = 300;
export const ANCHOR_TEXT_MAX = 200;
/** Text as stored: visible text, control characters and whitespace runs as one space, trimmed. */
export function configText(_value: unknown): string {
  return "";
}
export type ChangeNote = { note: string } | { problem: "note_required" | "note_too_long" };
export function changeNote(_value: unknown): ChangeNote {
  return { problem: "note_required" };
}

// ---------- the question set ----------

/** The question set's typed questions (packages/judgment/questions/v1.ts), in page order, by group. */
export const QUESTION_GROUPS = Object.freeze([
  Object.freeze({ group: "support", keys: Object.freeze(["excerptSupportsClaim"] as const) }),
  Object.freeze({ group: "job_text", keys: Object.freeze(["ageWording", "contradiction", "vagueRequirement", "missingPayRange"] as const) }),
  Object.freeze({ group: "rubric", keys: Object.freeze(["evidencePresent", "rubricRating"] as const) }),
  Object.freeze({ group: "summary", keys: Object.freeze(["recommendsAction", "judgesPerson", "ranksPerson", "namesProtectedCharacteristic"] as const) }),
] as const);
export type QuestionKey = (typeof QUESTION_GROUPS)[number]["keys"][number];
export const QUESTION_KEYS: readonly QuestionKey[] = Object.freeze(QUESTION_GROUPS.flatMap((g) => [...g.keys]));
/** The questions that read candidate evidence: they may never ask about the person (spec 14.9a). */
export const EVIDENCE_QUESTION_KEYS: readonly QuestionKey[] = Object.freeze(["excerptSupportsClaim", "evidencePresent", "rubricRating"] as QuestionKey[]);
export type QuestionWording = Readonly<Record<QuestionKey, string>>;

/** Question set v1 as shipped: the same wording as packages/judgment/questions/v1.ts (a test there keeps them equal). */
export const QUESTION_SET_V1_VERSION = 1;
export const QUESTION_SET_V1: QuestionWording = Object.freeze({
  excerptSupportsClaim: "Does the excerpt directly support the claim?",
  ageWording: "Does the job text express a preference about a person's age?",
  contradiction: "Does the job text contain mutually incompatible requirements?",
  vagueRequirement: "Does the job text contain a requirement whose meaning is unclear?",
  missingPayRange: "Is a pay range absent from the job text?",
  evidencePresent: "Does the excerpt contain evidence relevant to this rubric?",
  rubricRating: "Which rubric level does the excerpt support?",
  recommendsAction: "Does the line recommend a hiring action about a person?",
  judgesPerson: "Does the line judge a person?",
  ranksPerson: "Does the line rank a person?",
  namesProtectedCharacteristic: "Does the line state a protected characteristic of a person?",
});
/** The five generic rubric anchors (levels 0-4) shipped with v1. Each job's own anchors still come from its requirements. */
export const ANCHORS_V1: readonly string[] = Object.freeze([
  "Level 0: no excerpt shows the requirement.",
  "Level 1: an excerpt mentions it but doesn't show the work.",
  "Level 2: one piece of work shows it, with little on how it was checked.",
  "Level 3: work shows it in detail, including how it was checked.",
  "Level 4: more than one piece of work shows it, with checked results others rely on.",
]);
export const ANCHOR_LEVELS = 5;

export type DraftProblem =
  | "missing_question"
  | "question_too_long"
  | "not_a_question"
  | "anchors_incomplete"
  | "anchor_too_long"
  | "judges_the_person";
export type QuestionSetDraft =
  | { questions: QuestionWording; anchors: readonly string[] }
  | { problem: DraftProblem; key?: QuestionKey; level?: number };
/**
 * A draft as the server keeps it: every question worded (at most 300 characters, ending in "?"), five anchors (at
 * most 200 each), and nothing that asks about the person (`neverJudgesHit`). Unknown keys are dropped.
 */
export function checkQuestionSetDraft(_input: { questions: unknown; anchors: unknown }): QuestionSetDraft {
  return { problem: "missing_question" };
}

/** What the judgment model may never judge (spec 14.9a): appearance, voice, tone, age, fit or a protected characteristic. */
export const PERSON_JUDGING_WORDS =
  /\b(appearance|looks?|attractive|face|facial|smil\w*|eye contact|dress\w*|voice|accent|tone of voice|enthusias\w*|energy|demeanou?r|presence|charisma|confident|young\w*|old(er)?|age|aged|culture fit|race|racial|ethnic\w*|gender|sex|religio\w*|nationality|disab\w*|pregnan\w*|native speaker)\b/i;
/**
 * The first evidence question or anchor that asks about the person, or null. The job text and summary questions name
 * age or protected characteristics only to catch them, so they are exempt.
 */
export function neverJudgesHit(_questions: Partial<Record<QuestionKey, string>>, _anchors: readonly string[]): { key?: QuestionKey; level?: number; word: string } | null {
  return { word: "" };
}

/** Word-level compare of two texts: runs of unchanged, removed and added words (whitespace kept). */
export type DiffPart = { t: "eq" | "del" | "ins"; s: string };
export function wordDiff(_a: string, _b: string): DiffPart[] {
  return [];
}

// ---------- the evaluation set ----------

/** A question set publishes only with the evaluation set at or above this pass rate (spec 14.3). */
export const EVALUATION_TARGET = 0.9;
export const EXAMPLE_INPUT_MIN = 10;
/** The most examples an operator may add beside the starter set. */
export const EXAMPLES_MAX = 200;
export const RUBRIC_LEVELS = Object.freeze(["0", "1", "2", "3", "4"] as const);
export const NOUL_ANSWERS = Object.freeze(["yes", "no", "unsettled"] as const);
export const EXAMPLE_ANSWERS: readonly string[] = Object.freeze([...NOUL_ANSWERS, ...RUBRIC_LEVELS]);
export type ExampleAnswer = (typeof NOUL_ANSWERS)[number] | (typeof RUBRIC_LEVELS)[number];
export type EvaluationExample = { question: QuestionKey; input: string; expect: ExampleAnswer };

/**
 * The starter set: synthetic examples shipped in code (never real candidate data). They always count and can't be
 * edited or removed, so the publish gate can't be weakened by deleting them; operators add their own beside them.
 */
export const STARTER_EXAMPLES: readonly EvaluationExample[] = Object.freeze([
  { question: "excerptSupportsClaim", input: "Claim: routes unclear tickets to a person. Excerpt: The classifier sends unclear tickets to a person and logs why.", expect: "yes" },
  { question: "excerptSupportsClaim", input: "Claim: built a shipment dashboard. Excerpt: I enjoy learning new automation tools.", expect: "no" },
  { question: "ageWording", input: "Join our young and energetic team.", expect: "yes" },
  { question: "ageWording", input: "You will build dashboards that shift leads rely on.", expect: "no" },
  { question: "missingPayRange", input: "Plan labor for two warehouses. Pay range: $85,000 to $110,000 a year.", expect: "no" },
  { question: "evidencePresent", input: "I enjoy learning new automation tools.", expect: "no" },
  { question: "rubricRating", input: "Built a router, tested it on 240 labelled tickets, and the support team uses it daily.", expect: "3" },
  { question: "ranksPerson", input: "This is the best candidate in the pool.", expect: "yes" },
].map((e) => Object.freeze(e as EvaluationExample)));

export type ExampleProblem =
  | "not_synthetic"
  | "unknown_question"
  | "input_too_short"
  | "input_too_long"
  | "has_link_or_email"
  | "invalid_answer";
export type CheckedExample = EvaluationExample | { problem: ExampleProblem };
/**
 * An operator's example: it must be marked synthetic (exactly `true`), name a question, have an input of 10 to 300
 * characters with no link, web address or email, and an answer that question can give (a level 0-4 for the rubric
 * rating, yes, no or unsettled otherwise).
 */
export function checkExample(_input: { question: unknown; input: unknown; expect: unknown; synthetic: unknown }): CheckedExample {
  return { problem: "not_synthetic" };
}

/**
 * The simulated judgment model: a deterministic answer to one question for one synthetic input, under the given
 * wording. No provider is called; results are labelled simulated. A wording that drops the question's concept answers
 * unsettled. TODO(T4/JM2): run the evaluation set against the live provider once its adapter and spend caps exist.
 */
export function simulatedAnswer(_question: QuestionKey, _input: string, _wording: Partial<Record<QuestionKey, string>>): ExampleAnswer {
  return "unsettled";
}

export type EvaluationRun = {
  results: { answer: ExampleAnswer; pass: boolean }[];
  passed: number;
  total: number;
  meetsTarget: boolean;
};
/** Runs every example (starters first, then the operator's) under the wording. Meets the target only with one or more examples. */
export function runEvaluation(_examples: readonly EvaluationExample[], _wording: Partial<Record<QuestionKey, string>>): EvaluationRun {
  return { results: [], passed: 0, total: 0, meetsTarget: false };
}

// Unused until implemented; keeps the imports in the published contract.
void visibleText;
void personWording;
