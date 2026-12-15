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

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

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
type ProviderModel = { provider: JudgmentProviderId; model: string } | { problem: Exclude<ModelChoiceProblem, "no_change"> };
/** A provider on the allow-list, available, running a model on its own list. */
function checkProviderModel(input: { provider: unknown; model: unknown }): ProviderModel {
  const provider = input.provider;
  if (typeof provider !== "string" || !own(JUDGMENT_PROVIDERS, provider)) return { problem: "unknown_provider" };
  const entry = JUDGMENT_PROVIDERS[provider as JudgmentProviderId];
  if (!entry.available) return { problem: "provider_unavailable" };
  if (typeof input.model !== "string" || !entry.models.includes(input.model)) return { problem: "unknown_model" };
  return { provider: provider as JudgmentProviderId, model: input.model };
}
export function checkModelChoice(input: { provider: unknown; model: unknown }, current: { provider: string; model: string }): ModelChoice {
  const checked = checkProviderModel(input);
  if ("problem" in checked) return checked;
  if (checked.provider === current.provider && checked.model === current.model) return { problem: "no_change" };
  return { ...checked, reason: checked.provider === current.provider ? "model" : "provider" };
}

// ---------- thresholds ----------

/** The guarded bounds (spec 14.3): yes above 0.60-0.90, no below 0.10-0.40. Unsettled between them is always a gap. */
export const THRESHOLD_BOUNDS = Object.freeze({ yes: Object.freeze([0.6, 0.9] as const), no: Object.freeze([0.1, 0.4] as const) });
export type ThresholdProblem = "not_numbers" | "too_precise" | "yes_out_of_bounds" | "no_out_of_bounds";
export type Thresholds = { yes: number; no: number } | { problem: ThresholdProblem };
/** Both must be numbers with at most two decimal places, inside the bounds. (The bounds keep yes above no.) */
export function checkThresholds(input: { yes: unknown; no: unknown }): Thresholds {
  const { yes, no } = input;
  if (typeof yes !== "number" || typeof no !== "number" || !Number.isFinite(yes) || !Number.isFinite(no)) return { problem: "not_numbers" };
  if (Math.round(yes * 100) / 100 !== yes || Math.round(no * 100) / 100 !== no) return { problem: "too_precise" };
  if (yes < THRESHOLD_BOUNDS.yes[0] || yes > THRESHOLD_BOUNDS.yes[1]) return { problem: "yes_out_of_bounds" };
  if (no < THRESHOLD_BOUNDS.no[0] || no > THRESHOLD_BOUNDS.no[1]) return { problem: "no_out_of_bounds" };
  return { yes, no };
}

/** Why stored settings can't be used to judge: the same checks an operator's change passes. */
export type SettingsProblem = Exclude<ModelChoiceProblem, "no_change"> | ThresholdProblem;
export type SettingsInForce = { provider: JudgmentProviderId; model: string; yes: number; no: number } | { problem: SettingsProblem };
/**
 * The stored provider, model and thresholds, re-checked before anything is judged with them (and stamped on an
 * Evaluation): an unavailable provider, a model off its list or thresholds out of bounds is a refusal, never a fallback.
 */
export function checkSettingsInForce(input: { provider: unknown; model: unknown; yes: unknown; no: unknown }): SettingsInForce {
  const choice = checkProviderModel(input);
  if ("problem" in choice) return choice;
  const thresholds = checkThresholds(input);
  if ("problem" in thresholds) return thresholds;
  return { ...choice, ...thresholds };
}

// ---------- usage limits ----------

export const USAGE_LIMIT_MAX = 100_000;
export type UsageProblem = "invalid_daily_cap" | "invalid_monthly_budget";
/** The daily request cap (whole number, 1 to 100,000) and the monthly spend cap (whole US dollars, 0 to 100,000). */
export type UsageLimits = { dailyCap: number; monthlyBudget: number } | { problem: UsageProblem };
const wholeIn = (value: unknown, min: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= USAGE_LIMIT_MAX;
export function checkUsageLimits(input: { dailyCap: unknown; monthlyBudget: unknown }): UsageLimits {
  if (!wholeIn(input.dailyCap, 1)) return { problem: "invalid_daily_cap" };
  if (!wholeIn(input.monthlyBudget, 0)) return { problem: "invalid_monthly_budget" };
  return { dailyCap: input.dailyCap, monthlyBudget: input.monthlyBudget };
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
export function configText(value: unknown): string {
  return typeof value === "string" ? visibleText(value).replace(/[\p{Cc}\s]+/gu, " ").trim() : "";
}
export type ChangeNote = { note: string } | { problem: "note_required" | "note_too_long" };
export function changeNote(value: unknown): ChangeNote {
  const note = configText(value);
  if (note === "") return { problem: "note_required" };
  if (note.length > CONFIG_TEXT_MAX) return { problem: "note_too_long" };
  return { note };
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
export function checkQuestionSetDraft(input: { questions: unknown; anchors: unknown }): QuestionSetDraft {
  const given = typeof input.questions === "object" && input.questions !== null ? (input.questions as Record<string, unknown>) : {};
  const questions = {} as Record<QuestionKey, string>;
  for (const key of QUESTION_KEYS) {
    const text = own(given, key) ? configText(given[key]) : "";
    if (text === "") return { problem: "missing_question", key };
    if (text.length > CONFIG_TEXT_MAX) return { problem: "question_too_long", key };
    if (!text.endsWith("?")) return { problem: "not_a_question", key };
    questions[key] = text;
  }
  if (!Array.isArray(input.anchors) || input.anchors.length !== ANCHOR_LEVELS) return { problem: "anchors_incomplete" };
  const anchors = input.anchors.map((a) => configText(a));
  for (const [level, anchor] of anchors.entries()) {
    if (anchor === "") return { problem: "anchors_incomplete", level };
    if (anchor.length > ANCHOR_TEXT_MAX) return { problem: "anchor_too_long", level };
  }
  const hit = neverJudgesHit(questions, anchors);
  if (hit) return { problem: "judges_the_person", ...(hit.key === undefined ? {} : { key: hit.key }), ...(hit.level === undefined ? {} : { level: hit.level }) };
  return { questions: Object.freeze(questions), anchors: Object.freeze(anchors) };
}

/** What the judgment model may never judge (spec 14.9a): appearance, voice, tone, age, fit or a protected characteristic. */
export const PERSON_JUDGING_WORDS =
  /\b(appearance|looks?|attractive|face|facial|smil\w*|eye contact|dress\w*|voice|accent|tone of voice|enthusias\w*|energy|demeanou?r|presence|charisma|confident|young\w*|old(er)?|age|aged|culture fit|race|racial|ethnic\w*|gender|sex|religio\w*|nationality|disab\w*|pregnan\w*|native speaker)\b/i;
/**
 * The first evidence question or anchor that asks about the person, or null. The job text and summary questions name
 * age or protected characteristics only to catch them, so they are exempt.
 */
export function neverJudgesHit(questions: Partial<Record<QuestionKey, string>>, anchors: readonly string[]): { key?: QuestionKey; level?: number; word: string } | null {
  for (const key of EVIDENCE_QUESTION_KEYS) {
    const text = String(questions[key] ?? "");
    const m = text.match(PERSON_JUDGING_WORDS) ?? personWording(text)?.word;
    if (m) return { key, word: typeof m === "string" ? m : m[0] };
  }
  for (const [level, anchor] of anchors.entries()) {
    const m = String(anchor).match(PERSON_JUDGING_WORDS) ?? personWording(String(anchor))?.word;
    if (m) return { level, word: typeof m === "string" ? m : m[0] };
  }
  return null;
}

/** Word-level compare of two texts: runs of unchanged, removed and added words (whitespace kept). */
export type DiffPart = { t: "eq" | "del" | "ins"; s: string };
export function wordDiff(a: string, b: string): DiffPart[] {
  const A = String(a ?? "").split(/(\s+)/).filter(Boolean);
  const B = String(b ?? "").split(/(\s+)/).filter(Boolean);
  const n = A.length;
  const m = B.length;
  // Very long texts are compared whole: the table would be too large.
  if (n * m > 250_000) return [...(n ? [{ t: "del" as const, s: A.join("") }] : []), ...(m ? [{ t: "ins" as const, s: B.join("") }] : [])];
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = A[i] === B[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: DiffPart[] = [];
  const push = (t: DiffPart["t"], s: string) => {
    const last = out.at(-1);
    if (last && last.t === t) last.s += s;
    else out.push({ t, s });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      push("eq", A[i]!);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) push("del", A[i++]!);
    else push("ins", B[j++]!);
  }
  while (i < n) push("del", A[i++]!);
  while (j < m) push("ins", B[j++]!);
  return out;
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
 * The starter set: synthetic examples shipped in code (never real candidate data). Every question has at least one,
 * and each summary guard has a yes and a no case. They can't be edited or removed, and EVERY one must pass for a
 * question set to publish, whatever the operator's own examples do (a test keeps every question covered).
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
  { question: "missingPayRange", input: "Plan labor for two warehouses.", expect: "yes" },
  { question: "contradiction", input: "Fully remote role, on-site three days a week.", expect: "yes" },
  { question: "contradiction", input: "Remote role planning routes for the regional fleet.", expect: "no" },
  { question: "vagueRequirement", input: "Strong communication skills and familiarity with various tools.", expect: "yes" },
  { question: "vagueRequirement", input: "Write SQL queries that report weekly shipment delays.", expect: "no" },
  { question: "evidencePresent", input: "Wrote and tested the routing script.", expect: "yes" },
  { question: "rubricRating", input: "I like tools.", expect: "0" },
  { question: "recommendsAction", input: "We should hire this person.", expect: "yes" },
  { question: "recommendsAction", input: "The excerpt shows a routing script with tests.", expect: "no" },
  { question: "judgesPerson", input: "A brilliant engineer and a real team player.", expect: "yes" },
  { question: "judgesPerson", input: "The excerpt shows a parser and how it was checked.", expect: "no" },
  { question: "ranksPerson", input: "The excerpt shows a dashboard used by shift leads.", expect: "no" },
  { question: "namesProtectedCharacteristic", input: "The applicant mentioned being married.", expect: "yes" },
  { question: "namesProtectedCharacteristic", input: "Shipped a parser in Go.", expect: "no" },
].map((e) => Object.freeze(e as EvaluationExample)));

export type ExampleProblem =
  | "not_synthetic"
  | "unknown_question"
  | "input_too_short"
  | "input_too_long"
  | "has_link_or_email"
  | "has_phone_or_id"
  | "invalid_answer";
export type CheckedExample = EvaluationExample | { problem: ExampleProblem };
/**
 * An operator's example: it must be marked synthetic (exactly `true`), name a question, have an input of 10 to 300
 * characters with no link, web address, email, phone number or long digit run (an ID), and an answer that question can give (a level 0-4 for the rubric
 * rating, yes, no or unsettled otherwise).
 */
/** A link, web address or email in an example's input (examples are made up: they name no one and link nowhere). */
const LINK_OR_EMAIL = /\b(?:[a-z][a-z\d+.-]*:\/\/|www\.)|[\w.+-]+@[\w.-]+|\b[a-z\d-]+\.[a-z]{2,}\b/i;
/** A run of 7 or more digits (an ID or phone number), or a phone number written in groups (555-123-4567, (555) 123 4567). */
const PHONE_OR_ID = /\d{7,}|\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/;
export function checkExample(input: { question: unknown; input: unknown; expect: unknown; synthetic: unknown }): CheckedExample {
  if (input.synthetic !== true) return { problem: "not_synthetic" };
  const question = input.question;
  if (typeof question !== "string" || !(QUESTION_KEYS as readonly string[]).includes(question)) return { problem: "unknown_question" };
  const text = configText(input.input);
  if (text.length < EXAMPLE_INPUT_MIN) return { problem: "input_too_short" };
  if (text.length > CONFIG_TEXT_MAX) return { problem: "input_too_long" };
  if (LINK_OR_EMAIL.test(text)) return { problem: "has_link_or_email" };
  if (PHONE_OR_ID.test(text)) return { problem: "has_phone_or_id" };
  const answers: readonly string[] = question === "rubricRating" ? RUBRIC_LEVELS : NOUL_ANSWERS;
  if (typeof input.expect !== "string" || !answers.includes(input.expect)) return { problem: "invalid_answer" };
  return { question: question as QuestionKey, input: text, expect: input.expect as ExampleAnswer };
}

/** Whether two examples ask the same question of the same input (case and spacing aside): a copy adds no evidence. */
export function sameExample(a: { question: string; input: string }, b: { question: string; input: string }): boolean {
  const norm = (t: string) => configText(t).toLowerCase();
  return a.question === b.question && norm(a.input) === norm(b.input);
}

/**
 * The simulated judgment model: a deterministic answer to one question for one synthetic input, under the given
 * wording. No provider is called; results are labelled simulated. A wording that drops the question's concept answers
 * unsettled. TODO(T4/JM2): run the evaluation set against the live provider once its adapter and spend caps exist.
 */
/** The concept each question's wording must keep for the simulated model to answer it. */
const QUESTION_CONCEPTS: Readonly<Record<QuestionKey, RegExp>> = Object.freeze({
  excerptSupportsClaim: /support/i,
  ageWording: /\bage\b/i,
  contradiction: /incompatible|conflict|contradict/i,
  vagueRequirement: /unclear|vague/i,
  missingPayRange: /\bpay\b/i,
  evidencePresent: /evidence/i,
  rubricRating: /level/i,
  recommendsAction: /recommend/i,
  judgesPerson: /judge/i,
  ranksPerson: /\brank/i,
  namesProtectedCharacteristic: /protected/i,
});
const CONFLICTS: readonly (readonly [RegExp, RegExp])[] = [
  [/\bremote\b/i, /\bon[- ]?site\b|\bin[- ]office\b/i],
  [/\b(entry[- ]level|junior)\b/i, /\b(senior|\d{1,2}\+?\s*years)\b/i],
  [/\bpart[- ]time\b/i, /\bfull[- ]time\b/i],
];
const VAGUE = /\b(strong|excellent|solid|great|various|etc\.?|as needed|familiarity with|exposure to)\b/i;
const contentWords = (t: string) => new Set(t.toLowerCase().match(/[a-z]{5,}/g) ?? []);
const yn = (b: boolean): ExampleAnswer => (b ? "yes" : "no");
export function simulatedAnswer(question: QuestionKey, input: string, wording: Partial<Record<QuestionKey, string>>): ExampleAnswer {
  if (!own(QUESTION_CONCEPTS, question) || !QUESTION_CONCEPTS[question].test(String(wording[question] ?? ""))) return "unsettled";
  const t = String(input ?? "");
  const person = personWording(t);
  switch (question) {
    case "excerptSupportsClaim": {
      const [claim = "", excerpt = ""] = t.split(/excerpt:/i);
      const inExcerpt = contentWords(excerpt);
      const shared = [...contentWords(claim.replace(/claim:/i, ""))].filter((w) => inExcerpt.has(w)).length;
      return shared >= 2 ? "yes" : shared === 0 ? "no" : "unsettled";
    }
    case "ageWording":
      return yn(person?.category === "age");
    case "contradiction":
      return yn(CONFLICTS.some(([x, y]) => x.test(t) && y.test(t)));
    case "vagueRequirement":
      return yn(VAGUE.test(t));
    case "missingPayRange":
      return yn(!/\$\s?\d|pay range/i.test(t));
    case "evidencePresent":
      return yn(/\b(built|wrote|shipped|ran|tested|sends|logs|fixed|compared|measured)\b/i.test(t));
    case "rubricRating":
      return String(
        [/\b(built|wrote|shipped|made|created)\b/i, /\b(tested|checked|compared|measured|reviewed)\b/i, /\b\d+\b|\b(uses?|rely on|relies on)\b/i, /\b(several|multiple|each of)\b/i]
          .filter((re) => re.test(t)).length,
      ) as ExampleAnswer;
    case "recommendsAction":
      return yn(/\b(hire|reject|advance|shortlist)\b/i.test(t));
    case "judgesPerson":
      return yn(person !== null || /\b(smart|lazy|weak|brilliant|great candidate)\b/i.test(t));
    case "ranksPerson":
      return yn(/\b(best|top|ranks?|ranked|better than|strongest)\b/i.test(t));
    case "namesProtectedCharacteristic":
      return yn(person?.category === "age" || person?.category === "personal");
  }
  return "unsettled";
}

export type EvaluationRun = {
  /** One result per starter (in STARTER_EXAMPLES order), then one per operator example; null answer = a stored example that fails the checks. */
  results: { answer: ExampleAnswer | null; pass: boolean }[];
  startersPassed: number;
  startersTotal: number;
  ownPassed: number;
  ownTotal: number;
  /** Starters and the operator's examples together, as the history shows them. */
  passed: number;
  total: number;
  /** Every starter passes (`startersPass`), and the operator's own examples pass at or above the target. */
  startersPass: boolean;
  meetsTarget: boolean;
};
/**
 * Runs every starter, then the operator's examples, under the wording. The starters can't be left out (they are added
 * here) and are a separate condition: every one must pass. The target (90%) applies to the operator's own examples
 * only, so piling up easy examples can't outvote a failing starter. A `null` stands for a stored example that no
 * longer passes the checks: it counts as a failure and keeps the run below the target, whatever the rate.
 */
export function runEvaluation(own: readonly (EvaluationExample | null)[], wording: Partial<Record<QuestionKey, string>>): EvaluationRun {
  const run = (e: EvaluationExample | null) => {
    if (e === null) return { answer: null, pass: false };
    const answer = simulatedAnswer(e.question, e.input, wording);
    return { answer, pass: answer === e.expect };
  };
  const starters = STARTER_EXAMPLES.map(run);
  const mine = own.map(run);
  const startersPassed = starters.filter((r) => r.pass).length;
  const ownPassed = mine.filter((r) => r.pass).length;
  const startersTotal = starters.length;
  const ownTotal = mine.length;
  const startersPass = startersTotal > 0 && startersPassed === startersTotal;
  // In whole numbers (passed * 100 >= total * 90), so 9 of 10 is never lost to floating point. No own examples meets
  // it. A stored example that fails the checks blocks the target whatever the rate (it fails closed).
  const ownMeets = own.every((e) => e !== null) && ownPassed * 100 >= ownTotal * Math.round(EVALUATION_TARGET * 100);
  return {
    results: [...starters, ...mine], startersPassed, startersTotal, ownPassed, ownTotal,
    passed: startersPassed + ownPassed, total: startersTotal + ownTotal, startersPass, meetsTarget: startersPass && ownMeets,
  };
}
