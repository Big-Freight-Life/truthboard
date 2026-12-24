import { personWording, type PersonHit } from "./job";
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
  return Object.freeze([...LOCKED_CORE_RULES, ...LOCKED_EXTRA_RULES[assistant]]);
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
  const parts: PromptPart[] = [
    { part: "locked", text: lockedRules(assistant).map((rule) => `- ${rule}.`).join("\n") },
    { part: "operator", text: configText(instructions) || "(none)" },
  ];
  if (assistant === "jda") parts.push({ part: "style", text: configText(style) || STYLE_SLOT_LINE });
  return parts;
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
  const tool = ASSISTANT_TOOLS[assistant].find((t) => t.key === key);
  if (!tool || tool.lock === "never") return false;
  if (tool.lock === "always") return true;
  return own(tools, key) && tools[key] === true;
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
  return GUARDS.filter((g) => !(g.key === "stats" && assistant === "gather"));
}
/** Whether a guardrail is on: a locked one always is; an unknown one, or one the assistant doesn't have, never. */
export function guardOn(assistant: AssistantKey, key: string, guards: Readonly<Record<string, boolean>>): boolean {
  const guard = guardsFor(assistant).find((g) => g.key === key);
  if (!guard) return false;
  if (guard.locked) return true;
  return own(guards, key) && guards[key] === true;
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
  const id = value.id;
  if (typeof id !== "string" || !ASSISTANT_MODEL_IDS.includes(id)) return { problem: "unknown_model" };
  const t = value.temperature;
  if (typeof t !== "number" || !Number.isFinite(t) || t < TEMPERATURE_RANGE[0] || t > TEMPERATURE_RANGE[1] || Math.round(t * 10) / 10 !== t) return { problem: "invalid_temperature" };
  const l = value.maxLen;
  if (typeof l !== "number" || !Number.isInteger(l) || l < MAX_LENGTH_RANGE[0] || l > MAX_LENGTH_RANGE[1]) return { problem: "invalid_max_length" };
  return { model: { id, temperature: t, maxLen: l } };
}

// ---------- instructions ----------

export const INSTRUCTIONS_MAX = 1500;
export type InstructionsProblem = "too_long" | "person_wording" | "protected_wording" | "has_link_or_email";
/**
 * The operator's instructions, as stored (whitespace runs, line breaks included, become one space). Refused when longer
 * than 1,500 characters, or with person wording, protected characteristics, a link or an email: the locked rules forbid them.
 */
export function checkInstructions(value: unknown): { text: string } | { problem: InstructionsProblem; word?: string } {
  const text = configText(value);
  if (text.length > INSTRUCTIONS_MAX) return { problem: "too_long" };
  const hit = personWording(text);
  if (hit) return { problem: isProtected(hit) ? "protected_wording" : "person_wording", word: hit.word };
  if (hasIdentity(text)) return { problem: "has_link_or_email" };
  return { text };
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
  return {
    instructions: DEFAULT_INSTRUCTIONS[assistant],
    knowledge: { ...DEFAULT_KNOWLEDGE[assistant] },
    tools: Object.fromEntries(unlockedTools(assistant).map((key) => [key, true])),
    guards: { length: true },
    model: { id: "simulated", temperature: 0.2, maxLen: 300 },
  };
}
/** Switches as stored: exactly the unlocked keys, each a boolean (missing ones off). Locked and unknown keys are dropped. */
export function normalizeTools(assistant: AssistantKey, values: Readonly<Record<string, unknown>>): Record<string, boolean> {
  return switchesOf(unlockedTools(assistant), values);
}
export function normalizeGuards(assistant: AssistantKey, values: Readonly<Record<string, unknown>>): Record<string, boolean> {
  return switchesOf(unlockedGuards(assistant), values);
}
export function normalizeKnowledge(values: Readonly<Record<string, unknown>>): Record<KnowledgeKey, boolean> {
  return switchesOf(KNOWLEDGE_KEYS, values) as Record<KnowledgeKey, boolean>;
}
export type ConfigProblem = InstructionsProblem | ModelProblem | "invalid_config";
/** A stored configuration re-checked whole (for reading one in force): the same rules as each edit. */
export function checkAssistantConfig(assistant: AssistantKey, value: unknown): { config: AssistantConfig } | { problem: ConfigProblem } {
  if (!isRecord(value)) return { problem: "invalid_config" };
  const knowledge = exactSwitches(value.knowledge, KNOWLEDGE_KEYS);
  const tools = exactSwitches(value.tools, unlockedTools(assistant));
  const guards = exactSwitches(value.guards, unlockedGuards(assistant));
  if (!knowledge || !tools || !guards || !isRecord(value.model) || typeof value.instructions !== "string") return { problem: "invalid_config" };
  const instructions = checkInstructions(value.instructions);
  if ("problem" in instructions) return { problem: instructions.problem };
  if (instructions.text !== value.instructions) return { problem: "invalid_config" };
  const model = checkAssistantModel(value.model);
  if ("problem" in model) return { problem: model.problem };
  return { config: { instructions: instructions.text, knowledge: knowledge as Record<KnowledgeKey, boolean>, tools, guards, model: model.model } };
}
export function sameConfig(a: AssistantConfig, b: AssistantConfig): boolean {
  return canonical(a) === canonical(b);
}
/**
 * Whether publishing `to` over `from` pauses AI ratings: a model change in the evidence gathering or criteria
 * assistant (their output, excerpts and rubric levels, feeds what is judged). The job description assistant never
 * pauses; nothing but the model does.
 */
export function pausesRatings(assistant: AssistantKey, from: AssistantConfig, to: AssistantConfig): boolean {
  return (assistant === "gather" || assistant === "criteria") && from.model.id !== to.model.id;
}
export type ConfigChange = { label: string; from: string; to: string; parts: DiffPart[] };
/** Field by field, word level: only changed fields, in page order. */
export function configDiff(assistant: AssistantKey, from: AssistantConfig, to: AssistantConfig): ConfigChange[] {
  const a = flatConfig(assistant, from);
  const b = flatConfig(assistant, to);
  return b
    .map(([label, value], i) => ({ label, from: a[i]![1], to: value }))
    .filter((x) => x.from !== x.to)
    .map((x) => ({ ...x, parts: wordDiff(x.from, x.to) }));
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
  const name = configText(value.name);
  if (name === "") return { problem: "name_required" };
  if (name.length > TEST_NAME_MAX) return { problem: "name_too_long" };
  const input = configText(value.input);
  if (input === "") return { problem: "input_required" };
  if (input.length > TEST_INPUT_MAX) return { problem: "input_too_long" };
  // Evidence gathering's tests check that links and emails are masked, so only they may hold one.
  if (assistant !== "gather" && hasIdentity(input)) return { problem: "has_link_or_email" };
  const listed = Array.isArray(value.expect) ? value.expect : [];
  const expect = [...new Set(listed.filter((q): q is TestQuality => typeof q === "string" && (TEST_QUALITIES as readonly string[]).includes(q)))];
  if (expect.length === 0) return { problem: "no_expected_quality" };
  return { test: { name, input, expect } };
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
  return { on: true, checks: Object.fromEntries(unfixedChecks(assistant).map((key) => [key, true])), reviewMonths: assistant === "jda" ? 6 : null };
}
export type GeneralProblem = "invalid_review_months";
/**
 * The General section as stored: on/off, the assistant's own unfixed checks (unknown keys dropped; the criteria
 * assistant's fixed checks are never stored and always on) and, for the job description assistant only, the trend
 * review period (a whole number of 1 to 24 months).
 */
export function checkGeneral(assistant: AssistantKey, value: { on?: unknown; checks?: unknown; reviewMonths?: unknown }): { general: AssistantGeneral } | { problem: GeneralProblem } {
  let reviewMonths: number | null = null;
  if (assistant === "jda") {
    const m = value.reviewMonths;
    if (typeof m !== "number" || !Number.isInteger(m) || m < REVIEW_MONTHS_RANGE[0] || m > REVIEW_MONTHS_RANGE[1]) return { problem: "invalid_review_months" };
    reviewMonths = m;
  }
  const checks = switchesOf(unfixedChecks(assistant), isRecord(value.checks) ? value.checks : {});
  return { general: { on: value.on === true, checks, reviewMonths } };
}
/** Whether a check is on: a fixed one always (while the assistant is on), an unknown one never. */
export function checkOn(assistant: AssistantKey, key: string, general: AssistantGeneral): boolean {
  if (!general.on) return false;
  if (assistant === "criteria" && CRITERIA_CHECKS.some((c) => c.fixed && c.key === key)) return true;
  return unfixedChecks(assistant).includes(key) && own(general.checks, key) && general.checks[key] === true;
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
  const raw = isRecord(value.limits) ? value.limits : {};
  const limits = {} as Record<LimitKey, number>;
  for (const l of AGENT_LIMITS) {
    const n = own(raw, l.key) ? raw[l.key] : undefined;
    if (typeof n !== "number" || !Number.isInteger(n) || n < l.min || n > l.max) return { problem: "invalid_limit", limit: l.key };
    limits[l.key] = n;
  }
  const sources = switchesOf(SOURCE_KEYS, isRecord(value.sources) ? value.sources : {}) as Record<SourceKey, boolean>;
  return { settings: { sources, limits } };
}

// ---------- guardrail check (Try an output, and every run) ----------

export type GuardHit = { guard: GuardKey; word: string | null };
/** The first guardrail an output fails under this configuration, or null. Runs before anything is shown. */
export function guardCheck(assistant: AssistantKey, text: string, config: AssistantConfig): GuardHit | null {
  const t = String(text ?? "");
  const hit = personWording(t);
  if (hit && isProtected(hit) && guardOn(assistant, "protected", config.guards)) return { guard: "protected", word: hit.word };
  if (hit && !isProtected(hit) && guardOn(assistant, "person", config.guards)) return { guard: "person", word: hit.word };
  const identity = firstIdentity(t);
  if (identity !== null && guardOn(assistant, "identity", config.guards)) return { guard: "identity", word: identity };
  const stat = t.match(STATISTIC);
  if (stat && !CITED.test(t) && guardOn(assistant, "stats", config.guards)) return { guard: "stats", word: stat[0] };
  if (guardOn(assistant, "length", config.guards) && words(t) > config.model.maxLen) return { guard: "length", word: null };
  return null;
}
export const MASKED_OUTPUT_MAX = 200;
/**
 * A blocked output as it may be shown or recorded: the hit word replaced with [blocked], links and emails with
 * [hidden], at most 200 characters. Never the output as written.
 */
export function maskBlockedOutput(text: string, hit: GuardHit): string {
  const t = String(text ?? "");
  const blocked = hit.word && hit.guard !== "identity" ? t.replace(hit.word, "[blocked]") : t;
  return clip(maskIdentity(blocked), MASKED_OUTPUT_MAX);
}
/**
 * Links, web addresses and emails replaced with [hidden]: every whitespace-separated word that holds one is hidden,
 * keeping only the brackets, quotes and sentence punctuation around it.
 */
export function maskIdentity(text: string): string {
  return String(text ?? "")
    .split(/(\s+)/)
    .map((part) => {
      if (!hasIdentity(part)) return part;
      const [start, end] = coreOf(part);
      return `${part.slice(0, start)}[hidden]${part.slice(end)}`;
    })
    .join("");
}
/** Whether the text holds a link, web address or email. */
export function hasIdentity(text: string): boolean {
  const t = String(text ?? "");
  return SCHEME.test(t) || WWW.test(t) || EMAIL.test(t) || DOMAIN.test(t);
}
/** The first word holding a link, web address or email, without the punctuation around it, or null. */
function firstIdentity(text: string): string | null {
  for (const part of text.split(/\s+/)) {
    if (!hasIdentity(part)) continue;
    const [start, end] = coreOf(part);
    return part.slice(start, end);
  }
  return null;
}
/** Where a word starts and ends once the brackets, quotes and sentence punctuation around it are left out. */
function coreOf(word: string): [number, number] {
  let start = 0;
  let end = word.length;
  while (start < end && LEADING.includes(word[start]!)) start += 1;
  while (end > start && TRAILING.includes(word[end - 1]!)) end -= 1;
  return [start, end];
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

// ---------- helpers ----------

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Age and personal characteristics (gender, religion, nationality, health, family) are protected; the rest is person wording. */
const isProtected = (hit: PersonHit) => hit.category === "age" || hit.category === "personal";
/*
 * A link, web address or email. Each check is a short fixed pattern, so it runs in linear time on any input (no
 * repeated prefix to backtrack over). Together they catch everything packages/judgment's state builder pattern does,
 * and a little more (a scheme after any letter, digit or + . -; an email or domain one character either side), which
 * only hides or refuses more.
 */
const SCHEME = /[a-z\d+.-]:\/\//i;
const WWW = /\bwww\./i;
const EMAIL = /[\w.+-]@[\w.-]/;
const DOMAIN = /[a-z\d-]\.[a-z]{2,}\b/i;
const LEADING = "([{<\"'“‘";
const TRAILING = ".,;:!?)]}>\"'”’";
const STATISTIC = /\b\d+(?:\.\d+)?\s*%|\b\d+(?:\.\d+)? percent\b/i;
const CITED = /\[source[:\]]|\(source:/i;
const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
/** At most `max` UTF-16 units, never splitting a surrogate pair. */
function clip(text: string, max: number): string {
  let out = "";
  for (const ch of text) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}
const unlockedTools = (assistant: AssistantKey) => ASSISTANT_TOOLS[assistant].filter((t) => !t.lock).map((t) => t.key);
const unlockedGuards = (assistant: AssistantKey) => guardsFor(assistant).filter((g) => !g.locked).map((g) => g.key as string);
const unfixedChecks = (assistant: AssistantKey): string[] =>
  assistant === "criteria" ? CRITERIA_CHECKS.filter((c) => !c.fixed).map((c) => c.key) : assistant === "jda" ? JDA_CHECKS.map((c) => c.key) : [];
/** Exactly these keys, each true only if stored as `true`. */
function switchesOf(keys: readonly string[], values: Readonly<Record<string, unknown>>): Record<string, boolean> {
  return Object.fromEntries(keys.map((key) => [key, own(values, key) && values[key] === true]));
}
/** The stored switches if they hold exactly these keys, each a boolean; otherwise null. */
function exactSwitches(value: unknown, keys: readonly string[]): Record<string, boolean> | null {
  if (!isRecord(value)) return null;
  const stored = Object.keys(value);
  if (stored.length !== keys.length || !keys.every((k) => own(value, k) && typeof value[k] === "boolean")) return null;
  return Object.fromEntries(keys.map((k) => [k, value[k] as boolean]));
}
const sortedEntries = (o: Readonly<Record<string, boolean>>) => Object.keys(o).sort().map((k) => [k, o[k]]);
const canonical = (c: AssistantConfig) =>
  JSON.stringify([c.instructions, sortedEntries(c.knowledge), sortedEntries(c.tools), sortedEntries(c.guards), c.model.id, c.model.temperature, c.model.maxLen]);
/** The configuration as the page lists it, field by field (for the version compare). */
function flatConfig(assistant: AssistantKey, c: AssistantConfig): [string, string][] {
  return [
    ["Operator instructions", c.instructions || "(none)"],
    ...KNOWLEDGE.map((k): [string, string] => [`Knowledge · ${k.label}`, c.knowledge[k.key] === true ? "On" : "Off"]),
    ...ASSISTANT_TOOLS[assistant].map((t): [string, string] => [`Tool · ${t.label}`, toolOn(assistant, t.key, c.tools) ? "Allowed" : "Not allowed"]),
    ...guardsFor(assistant).map((g): [string, string] => [`Guardrail · ${g.label}`, guardOn(assistant, g.key, c.guards) ? "On" : "Off"]),
    ["Model", ASSISTANT_MODELS.find((m) => m.id === c.model.id)?.label ?? c.model.id],
    ["Temperature", String(c.model.temperature)],
    ["Max length", `${c.model.maxLen} words`],
  ];
}

/** The shipped instructions: placeholders the operator replaces with their own. */
const DEFAULT_INSTRUCTIONS: Readonly<Record<AssistantKey, string>> = Object.freeze({
  jda: "[Placeholder] Write in short, plain sentences with a calm, direct tone. Suggest one change at a time and say why in a line. Keep the pay range, location and work mode the recruiter wrote.",
  criteria: "[Placeholder] Name the work a requirement covers in under eight words. Write each rubric level as what an excerpt would show, and keep the levels parallel so the step between them is clear.",
  gather: "[Placeholder] Prefer excerpts that show what was built, how it was checked and what happened. Keep each excerpt to the candidate’s own words, with its time code or paragraph.",
});
const DEFAULT_KNOWLEDGE: Readonly<Record<AssistantKey, Record<KnowledgeKey, boolean>>> = Object.freeze({
  jda: { trends: true, library: true, style: true, glossary: true },
  criteria: { trends: false, library: true, style: false, glossary: true },
  gather: { trends: false, library: false, style: false, glossary: true },
});
