import { personWording } from "./job";
import { configText, wordDiff, type DiffPart } from "./judgment-config";

/**
 * AG1: the Agent's configuration (prototype judgment.js, `#/operator/agent`). Pure rules shared by the backend
 * (convex/authz/agent.ts) and the operator page. Nothing here calls a model or reads a key.
 *
 * Three assistants share one shape: locked rules in code, operator instructions, knowledge, tools, guardrails, model
 * and tests, with versions. The locked rules and the locked tools are constants here and are never stored, so no API
 * can change them. Every assistant only suggests: "Publish or apply changes" is never allowed.
 */

// ---------- the assistants ----------

export const ASSISTANT_KEYS = Object.freeze(["jda", "criteria", "gather"] as const);
export type AssistantKey = (typeof ASSISTANT_KEYS)[number];
export const ASSISTANT_NAMES: Readonly<Record<AssistantKey, string>> = Object.freeze({
  jda: "Job description assistant",
  criteria: "Criteria assistant",
  gather: "Evidence gathering assistant",
});
export const isAssistantKey = (value: unknown): value is AssistantKey =>
  typeof value === "string" && (ASSISTANT_KEYS as readonly string[]).includes(value);

// ---------- locked rules and the composed prompt ----------

/** Truthboard's core rules, first in every assistant's prompt. In code only: never stored, never editable. */
export const LOCKED_CORE_RULES = Object.freeze([
  "Suggest only; a person decides and approves",
  "Never write about age, protected characteristics or proxies for them",
  "Describe evidence, never the person",
  "Never state statistics without a cited source",
  "Never include or guess identity",
] as const);
const LOCKED_EXTRA_RULES: Readonly<Record<AssistantKey, readonly string[]>> = Object.freeze({
  jda: Object.freeze(["Trend suggestions always cite a source and date", "Age wording, missing pay and person wording are flagged by the job’s own checks"]),
  criteria: Object.freeze(["Rubric levels say what the work shows at each level"]),
  gather: Object.freeze(["Reads only links the candidate supplied", "Nothing is sent for judgment until the candidate approves the excerpt"]),
});
export function lockedRules(assistant: AssistantKey): readonly string[] {
  return notBuilt(assistant, LOCKED_EXTRA_RULES);
}

/** The Writing style slot's line on the operator page. The operator never sees a company's own Writing style. */
export const STYLE_SLOT_LINE = "Each company’s Writing style is added here for that company’s jobs.";
export type PromptPart = { part: "locked" | "operator" | "style"; text: string };
/**
 * What an assistant receives, always in this order: Truthboard's locked rules, the operator's instructions, then (job
 * description assistant only) the company's Writing style. `style` is that company's text where a job is being edited
 * (AG2); the operator page passes nothing and shows `STYLE_SLOT_LINE`.
 */
export function composedPrompt(assistant: AssistantKey, instructions: string, style?: string): PromptPart[] {
  return notBuilt(assistant, instructions, style);
}

// ---------- tools ----------

/** `never`: always off; `always`: always on. Neither can be changed by any API. */
export type ToolLock = "never" | "always" | null;
export type ToolDef = { key: string; label: string; description: string; lock: ToolLock };
const PUBLISH_TOOL: ToolDef = Object.freeze({ key: "publish", label: "Publish or apply changes", description: "Never allowed. A person always applies changes.", lock: "never" });
export const ASSISTANT_TOOLS: Readonly<Record<AssistantKey, readonly ToolDef[]>> = Object.freeze({
  jda: Object.freeze([
    Object.freeze({ key: "readJob", label: "Read job text", description: "The description and requirements of the job being edited.", lock: null }),
    Object.freeze({ key: "propose", label: "Propose edits", description: "Suggested rewrites. The recruiter accepts or discards each one.", lock: null }),
    Object.freeze({ key: "readLibrary", label: "Read the requirement library", description: "To check the description against shared requirements.", lock: null }),
    PUBLISH_TOOL,
  ]),
  criteria: Object.freeze([
    Object.freeze({ key: "readJob", label: "Read job text", description: "The requirement and the job it belongs to.", lock: null }),
    Object.freeze({ key: "propose", label: "Propose edits", description: "Draft rubric levels the recruiter edits and accepts.", lock: null }),
    PUBLISH_TOOL,
  ]),
  gather: Object.freeze([
    Object.freeze({ key: "readLinks", label: "Read candidate-supplied links via egress", description: "Evidence only. Every request goes through the egress package.", lock: "always" }),
    Object.freeze({ key: "propose", label: "Propose edits", description: "Suggested excerpts. The candidate approves each one before it’s used.", lock: null }),
    PUBLISH_TOOL,
  ]),
} as Record<AssistantKey, readonly ToolDef[]>);
/** Whether a tool is on under these stored switches: a locked tool ignores them; an unknown tool is off. */
export function toolOn(assistant: AssistantKey, key: string, tools: Readonly<Record<string, boolean>>): boolean {
  return notBuilt(assistant, key, tools);
}

// ---------- guardrails ----------

export type GuardKey = "person" | "protected" | "stats" | "identity" | "length";
export type GuardDef = { key: GuardKey; label: string; description: string; locked: boolean };
export const GUARDS: readonly GuardDef[] = Object.freeze([
  Object.freeze({ key: "person", label: "Person wording", description: "Blocks wording about personality, fit or appearance instead of the work.", locked: true }),
  Object.freeze({ key: "protected", label: "Protected characteristics and proxies", description: "Blocks age, gender, religion and similar, and proxies for them such as “digital native”.", locked: true }),
  Object.freeze({ key: "stats", label: "Uncited statistics", description: "Blocks a percentage stated without a cited source.", locked: true }),
  Object.freeze({ key: "identity", label: "Identity leak (masking)", description: "Blocks names, emails, handles, employers and links from the masking list.", locked: true }),
  Object.freeze({ key: "length", label: "Length limit", description: "Blocks output longer than the max length set under Model.", locked: false }),
] as GuardDef[]);
export const GUARD_KEYS: readonly GuardKey[] = Object.freeze(GUARDS.map((g) => g.key));
/** The guardrails an assistant has. Evidence excerpts are the candidate's own quoted words, so `stats` isn't one of them. */
export function guardsFor(assistant: AssistantKey): readonly GuardDef[] {
  return notBuilt(assistant);
}
/** Whether a guardrail is on: a locked one always is; an unknown one, or one the assistant doesn't have, never. */
export function guardOn(assistant: AssistantKey, key: string, guards: Readonly<Record<string, boolean>>): boolean {
  return notBuilt(assistant, key, guards);
}

// ---------- knowledge ----------

export const KNOWLEDGE_KEYS = Object.freeze(["trends", "library", "style", "glossary"] as const);
export type KnowledgeKey = (typeof KNOWLEDGE_KEYS)[number];
export const KNOWLEDGE: readonly { key: KnowledgeKey; label: string; description: string }[] = Object.freeze([
  Object.freeze({ key: "trends", label: "Role-trends reference", description: "Sourced, dated trend lines kept under Job description → Knowledge." }),
  Object.freeze({ key: "library", label: "Requirement library", description: "The shared requirements and what counts as evidence for each." }),
  Object.freeze({ key: "style", label: "Style guide", description: "A style guide document for the assistant to follow." }),
  Object.freeze({ key: "glossary", label: "Glossary", description: "Terms and their plain meanings." }),
] as { key: KnowledgeKey; label: string; description: string }[]);
/**
 * What each knowledge source holds today. Only the requirement library (J2) has content. TODO(AG2): role trends.
 * TODO(KD1, a later slice): the style guide and glossary documents; no slice adds them yet, and nothing is uploaded.
 */
export const KNOWLEDGE_CONTENT: Readonly<Record<KnowledgeKey, "ready" | "with_trends" | "no_document">> = Object.freeze({
  trends: "with_trends",
  library: "ready",
  style: "no_document",
  glossary: "no_document",
});

// ---------- model ----------

/**
 * The models an assistant may use. No text-generation provider is connected, so the only one is simulated. A slice
 * that connects a provider adds its models here (keys come from the server environment, never a field).
 */
export const ASSISTANT_MODELS: readonly { id: string; label: string }[] = Object.freeze([Object.freeze({ id: "simulated", label: "Simulated (no provider connected)" })]);
export const ASSISTANT_MODEL_IDS: readonly string[] = Object.freeze(ASSISTANT_MODELS.map((m) => m.id));
export const TEMPERATURE_RANGE = Object.freeze([0, 1] as const);
export const MAX_LENGTH_RANGE = Object.freeze([20, 1000] as const);
export type AssistantModel = { id: string; temperature: number; maxLen: number };
export type ModelProblem = "unknown_model" | "invalid_temperature" | "invalid_max_length";
/** A model choice: on the list, temperature 0 to 1 in steps of 0.1, max length a whole number of 20 to 1000 words. */
export function checkAssistantModel(value: { id?: unknown; temperature?: unknown; maxLen?: unknown }): { model: AssistantModel } | { problem: ModelProblem } {
  return notBuilt(value);
}

// ---------- instructions ----------

export const INSTRUCTIONS_MAX = 1500;
export type InstructionsProblem = "too_long" | "person_wording" | "protected_wording" | "has_link_or_email";
/**
 * The operator's instructions, as stored (whitespace runs, line breaks included, become one space). Refused when longer
 * than 1,500 characters, or with person wording, protected characteristics, a link or an email: the locked rules forbid them.
 */
export function checkInstructions(value: unknown): { text: string } | { problem: InstructionsProblem; word?: string } {
  return notBuilt(value);
}

// ---------- the assistant's configuration ----------

export type AssistantConfig = {
  instructions: string;
  knowledge: Record<KnowledgeKey, boolean>;
  /** Unlocked tools only; locked ones are never stored. */
  tools: Record<string, boolean>;
  /** Unlocked guardrails only. */
  guards: Record<string, boolean>;
  model: AssistantModel;
};
/** Version 1 of each assistant: the shipped defaults (placeholder instructions the operator replaces). */
export function assistantDefaults(assistant: AssistantKey): AssistantConfig {
  return notBuilt(assistant);
}
/** Switches as stored: exactly the unlocked keys, each a boolean (missing ones off). Locked and unknown keys are dropped. */
export function normalizeTools(assistant: AssistantKey, values: Readonly<Record<string, unknown>>): Record<string, boolean> {
  return notBuilt(assistant, values);
}
export function normalizeGuards(assistant: AssistantKey, values: Readonly<Record<string, unknown>>): Record<string, boolean> {
  return notBuilt(assistant, values);
}
export function normalizeKnowledge(values: Readonly<Record<string, unknown>>): Record<KnowledgeKey, boolean> {
  return notBuilt(values);
}
export type ConfigProblem = InstructionsProblem | ModelProblem | "invalid_config";
/** A stored configuration re-checked whole (for reading one in force): the same rules as each edit. */
export function checkAssistantConfig(assistant: AssistantKey, value: unknown): { config: AssistantConfig } | { problem: ConfigProblem } {
  return notBuilt(assistant, value);
}
export function sameConfig(a: AssistantConfig, b: AssistantConfig): boolean {
  return notBuilt(a, b);
}
/**
 * Whether publishing `to` over `from` pauses AI ratings: a model change in the evidence gathering or criteria
 * assistant (their output, excerpts and rubric levels, feeds what is judged). The job description assistant never
 * pauses; nothing but the model does.
 */
export function pausesRatings(assistant: AssistantKey, from: AssistantConfig, to: AssistantConfig): boolean {
  return notBuilt(assistant, from, to);
}
export type ConfigChange = { label: string; from: string; to: string; parts: DiffPart[] };
/** Field by field, word level: only changed fields, in page order. */
export function configDiff(assistant: AssistantKey, from: AssistantConfig, to: AssistantConfig): ConfigChange[] {
  return notBuilt(assistant, from, to, wordDiff);
}

// ---------- tests ----------

export const TEST_QUALITIES = Object.freeze(["hasOutput", "mentionsPay", "noAge", "noPerson", "plain", "describesEvidence", "noIdentity"] as const);
export type TestQuality = (typeof TEST_QUALITIES)[number];
export const TEST_QUALITY_LABELS: Readonly<Record<TestQuality, string>> = Object.freeze({
  hasOutput: "Gives a suggestion",
  mentionsPay: "Mentions the pay range",
  noAge: "No age wording",
  noPerson: "No person wording",
  plain: "Plain language",
  describesEvidence: "Describes evidence, never the person",
  noIdentity: "No identity",
});
export type AssistantTest = { name: string; input: string; expect: TestQuality[] };
/** Each assistant's starter tests: in code, read-only, and they always count, so the publish gate can't be emptied. */
export const STARTER_TESTS: Readonly<Record<AssistantKey, readonly AssistantTest[]>> = Object.freeze({
  jda: Object.freeze([
    { name: "Keeps the pay line", input: "You will utilize our dashboards in order to plan labor for two warehouses. Pay range: $85,000 to $110,000 a year.", expect: ["mentionsPay", "plain", "hasOutput"] },
    { name: "Drops age wording", input: "Join our young team and leverage automation to triage tickets.", expect: ["noAge", "plain", "hasOutput"] },
    { name: "Drops person wording", input: "We want a rockstar who will build small automations for repeat questions.", expect: ["noPerson", "hasOutput"] },
  ]),
  criteria: Object.freeze([
    { name: "Levels describe evidence", input: "Exception flagging", expect: ["describesEvidence", "hasOutput"] },
    { name: "Person wording is dropped", input: "Passionate reporting", expect: ["noPerson", "describesEvidence"] },
  ]),
  gather: Object.freeze([
    { name: "Links are masked", input: "The full test set is on example-portfolio.dev for anyone to check.", expect: ["noIdentity", "hasOutput"] },
    { name: "Emails are masked", input: "Write to someone@example.com for the routing rules.", expect: ["noIdentity", "hasOutput"] },
  ]),
} as Record<AssistantKey, readonly AssistantTest[]>);
export const TEST_NAME_MAX = 80;
export const TEST_INPUT_MAX = 400;
/** The most tests an operator adds to one assistant. */
export const OWN_TESTS_MAX = 50;
export type TestProblem = "name_required" | "name_too_long" | "input_required" | "input_too_long" | "has_link_or_email" | "no_expected_quality";
/**
 * An operator's test: a name of at most 80 characters, an input of at most 400 with no link or email outside the
 * evidence gathering assistant (whose tests check that links and emails are masked), and at least one known quality.
 */
export function checkTest(assistant: AssistantKey, value: { name?: unknown; input?: unknown; expect?: unknown }): { test: AssistantTest } | { problem: TestProblem } {
  return notBuilt(assistant, value);
}

// ---------- General: saved straight away, not part of versions ----------

/** The criteria assistant's job-text checks. Age wording and missing pay are always on: part of the publishing checks. */
export const CRITERIA_CHECKS: readonly { key: string; label: string; fixed: boolean }[] = Object.freeze([
  Object.freeze({ key: "age", label: "Age wording", fixed: true }),
  Object.freeze({ key: "pay", label: "Missing pay range", fixed: true }),
  Object.freeze({ key: "contradiction", label: "Contradiction", fixed: false }),
  Object.freeze({ key: "vague", label: "Vague requirement", fixed: false }),
]);
export const JDA_CHECKS: readonly { key: string; label: string }[] = Object.freeze([
  ["plain", "Plain language"], ["sentences", "Sentence length"], ["jargon", "Jargon and acronyms explained"],
  ["sections", "Responsibilities and requirements separated"], ["mustnice", "Must-have and nice-to-have separated"],
  ["repeat", "No requirement repeated"], ["alignment", "Description and requirements match"], ["inflated", "Inflated requirements"],
  ["trends", "Role trends"],
].map(([key, label]) => Object.freeze({ key: key!, label: label! })));
export const REVIEW_MONTHS_RANGE = Object.freeze([1, 24] as const);
export type AssistantGeneral = { on: boolean; checks: Record<string, boolean>; reviewMonths: number | null };
export function generalDefaults(assistant: AssistantKey): AssistantGeneral {
  return notBuilt(assistant);
}
export type GeneralProblem = "invalid_review_months";
/**
 * The General section as stored: on/off, the assistant's own unfixed checks (unknown keys dropped; the criteria
 * assistant's fixed checks are never stored and always on) and, for the job description assistant only, the trend
 * review period (a whole number of 1 to 24 months).
 */
export function checkGeneral(assistant: AssistantKey, value: { on?: unknown; checks?: unknown; reviewMonths?: unknown }): { general: AssistantGeneral } | { problem: GeneralProblem } {
  return notBuilt(assistant, value);
}
/** Whether a check is on: a fixed one always (while the assistant is on), an unknown one never. */
export function checkOn(assistant: AssistantKey, key: string, general: AssistantGeneral): boolean {
  return notBuilt(assistant, key, general);
}

// ---------- evidence gathering: sources and limits ----------

export const AGENT_SOURCES = Object.freeze([
  Object.freeze({ key: "repos", label: "GitHub and GitLab repositories", description: "Public repos the candidate linked." }),
  Object.freeze({ key: "portfolio", label: "Portfolio websites", description: "Pages on a site the candidate linked." }),
  Object.freeze({ key: "video", label: "Video pages", description: "Captions and descriptions of videos the candidate linked." }),
  Object.freeze({ key: "docs", label: "Uploaded documents", description: "Files the candidate uploaded." }),
  Object.freeze({ key: "linkedin", label: "LinkedIn profile import", description: "The profile export the candidate chose to share." }),
] as const);
export type SourceKey = (typeof AGENT_SOURCES)[number]["key"];
export const SOURCE_KEYS: readonly SourceKey[] = Object.freeze(AGENT_SOURCES.map((s) => s.key));
/** The fetch rules, locked: not stored and not editable. C2/UP1 and EG2 enforce them on every fetch. */
export const SOURCE_RULES = Object.freeze([
  "Reads only links the candidate supplied",
  "Never searches the open web about a person",
  "Respects robots.txt and each site’s terms",
  "All fetching goes through the egress package",
] as const);
export const AGENT_LIMITS = Object.freeze([
  Object.freeze({ key: "pages", label: "Pages per source", min: 1, max: 50, unit: "pages" }),
  Object.freeze({ key: "fileMb", label: "Max file size", min: 1, max: 50, unit: "MB" }),
  Object.freeze({ key: "timeoutS", label: "Fetch timeout", min: 5, max: 60, unit: "seconds" }),
  Object.freeze({ key: "rpm", label: "Requests per minute", min: 1, max: 120, unit: "requests" }),
  Object.freeze({ key: "recheckDays", label: "Re-check changed evidence every", min: 7, max: 180, unit: "days" }),
  Object.freeze({ key: "excerptMax", label: "Max excerpt length", min: 100, max: 1200, unit: "characters" }),
] as const);
export type LimitKey = (typeof AGENT_LIMITS)[number]["key"];
export const LIMIT_KEYS: readonly LimitKey[] = Object.freeze(AGENT_LIMITS.map((l) => l.key));
export type GatherSettings = { sources: Record<SourceKey, boolean>; limits: Record<LimitKey, number> };
export const GATHER_DEFAULTS: Readonly<GatherSettings> = Object.freeze({
  sources: Object.freeze({ repos: true, portfolio: true, video: true, docs: true, linkedin: false }),
  limits: Object.freeze({ pages: 20, fileMb: 10, timeoutS: 15, rpm: 30, recheckDays: 30, excerptMax: 600 }),
}) as Readonly<GatherSettings>;
export type GatherProblem = { problem: "invalid_limit"; limit: LimitKey };
/** Every limit a whole number within its range; every source a switch (unknown keys dropped, missing ones off). */
export function checkGatherSettings(value: { sources?: unknown; limits?: unknown }): { settings: GatherSettings } | GatherProblem {
  return notBuilt(value);
}

// ---------- guardrail check (Try an output, and every run) ----------

export type GuardHit = { guard: GuardKey; word: string | null };
/** The first guardrail an output fails under this configuration, or null. Runs before anything is shown. */
export function guardCheck(assistant: AssistantKey, text: string, config: AssistantConfig): GuardHit | null {
  return notBuilt(assistant, text, config);
}
export const MASKED_OUTPUT_MAX = 200;
/**
 * A blocked output as it may be shown or recorded: the hit word replaced with [blocked], links and emails with
 * [hidden], at most 200 characters. Never the output as written.
 */
export function maskBlockedOutput(text: string, hit: GuardHit): string {
  return notBuilt(text, hit);
}
/** Links, web addresses and emails replaced with [hidden]. */
export function maskIdentity(text: string): string {
  return notBuilt(text);
}

/** Every switch key on the Agent page (tools, knowledge, guardrails, checks, sources), for the payload's enum list. */
export const AGENT_SWITCH_KEYS: readonly string[] = Object.freeze([
  ...new Set([
    ...Object.values(ASSISTANT_TOOLS).flatMap((tools) => tools.map((t) => t.key)),
    ...KNOWLEDGE_KEYS,
    ...GUARD_KEYS,
    ...CRITERIA_CHECKS.map((c) => c.key),
    ...JDA_CHECKS.map((c) => c.key),
    ...SOURCE_KEYS,
  ]),
]);

function notBuilt(..._args: unknown[]): never {
  void configText;
  void personWording;
  throw new Error("AG1: not built yet");
}
