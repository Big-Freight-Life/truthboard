import {
  AGENT_LIMITS, AGENT_SOURCES, ASSISTANT_KEYS, ASSISTANT_MODELS, ASSISTANT_NAMES, ASSISTANT_TOOLS, CONFIG_TEXT_MAX, CRITERIA_CHECKS, GUARDS, INSTRUCTIONS_MAX,
  JDA_CHECKS, KNOWLEDGE, KNOWLEDGE_CONTENT, KNOWLEDGE_KEYS, MAX_LENGTH_RANGE, OWN_TESTS_MAX, REVIEW_MONTHS_RANGE, SOURCE_RULES, STYLE_SLOT_LINE,
  TEMPERATURE_RANGE, TEST_INPUT_MAX, TEST_NAME_MAX, TEST_QUALITIES, TEST_QUALITY_LABELS, composedPrompt, configDiff, guardsFor, lockedRules,
  type AssistantConfig, type AssistantKey, type KnowledgeKey,
} from '@truthboard/core';

/**
 * AG1: wording for Operator → Agent (prototype judgment.js `agentPage`). Display only: the server decides every rule
 * (who may change what, the checks, the test gate, the pause) and reports opaque codes, shown through
 * `agentErrorMessage`. The locked rules, tools and guardrails come from core, where they live in code. Operator-neutral;
 * no prices.
 */

export {
  AGENT_LIMITS, AGENT_SOURCES, ASSISTANT_KEYS, ASSISTANT_MODELS, ASSISTANT_NAMES, ASSISTANT_TOOLS, CONFIG_TEXT_MAX, CRITERIA_CHECKS, INSTRUCTIONS_MAX, JDA_CHECKS,
  KNOWLEDGE, MAX_LENGTH_RANGE, OWN_TESTS_MAX, REVIEW_MONTHS_RANGE, SOURCE_RULES, STYLE_SLOT_LINE, TEMPERATURE_RANGE, TEST_INPUT_MAX, TEST_NAME_MAX,
  TEST_QUALITIES, TEST_QUALITY_LABELS, composedPrompt, configDiff, guardsFor, lockedRules,
};

export const AGENT_TABS = [
  { id: 'jda', label: 'Job description' },
  { id: 'criteria', label: 'Criteria' },
  { id: 'gather', label: 'Evidence gathering' },
  { id: 'masking', label: 'Masking' },
  { id: 'runs', label: 'Run history' },
] as const;
export type AgentTab = (typeof AGENT_TABS)[number]['id'];
export const isAssistantTab = (tab: AgentTab): tab is AssistantKey => (ASSISTANT_KEYS as readonly string[]).includes(tab);

export const ASSISTANT_SECTIONS = [
  { id: 'general', label: 'General' },
  { id: 'instructions', label: 'Instructions' },
  { id: 'knowledge', label: 'Knowledge' },
  { id: 'tools', label: 'Tools' },
  { id: 'guardrails', label: 'Guardrails' },
  { id: 'model', label: 'Model' },
  { id: 'tests', label: 'Tests' },
  { id: 'versions', label: 'Versions' },
] as const;
export type AssistantSection = (typeof ASSISTANT_SECTIONS)[number]['id'];

export const GENERAL_ABOUT: Readonly<Record<AssistantKey, string>> = {
  jda: 'Reviews a job description for clarity, checks it against the requirements and suggests how the role is changing.',
  criteria: 'Turns a requirement into criteria the judgment model can use: the requirement, what counts as evidence and five rubric levels.',
  gather: 'Reads only the links and files a candidate supplied, and suggests excerpts the candidate approves before anything is judged.',
};
export const ON_LABEL: Readonly<Record<AssistantKey, { title: string; description: string }>> = {
  jda: { title: 'Job description assistant on', description: 'Shows the assistant in the job editor.' },
  criteria: { title: 'Criteria assistant on', description: 'Shows “Suggest rubric levels” on each of a job’s own requirements.' },
  gather: { title: 'Evidence gathering assistant on', description: 'Suggests excerpts from the sources a candidate supplied.' },
};
export const GENERAL_NOTE = 'Saved straight away; not part of versions.';
export const FIXED_CHECK_NOTE = 'Always on: part of the publishing checks.';
export const REVIEW_MONTHS_NOTE = 'Months. Older entries are marked Needs review and aren’t suggested.';
export const DRAFT_NOTE = 'Saved to the draft. Publish it under Versions.';
export const MODEL_NOTE = 'Only the simulated model is available until a text-generation provider is connected. Changing the model of the evidence gathering or criteria assistant pauses AI ratings everywhere until a new bias audit is recorded.';
export const KEY_LINE = 'Its key is read from the server environment. It’s never entered here.';
export const TESTS_NOTE = 'Starter tests ship with Truthboard and can’t be removed. Every test runs on the server against the draft, with the simulated assistant: no provider is called.';
export const PUBLISH_NOTE = 'Publishing needs a change note and every test passing, run on the server. A model change in the evidence gathering or criteria assistant pauses AI ratings everywhere until a new bias audit is recorded.';
export const ROLLBACK_NOTE = 'Rolling back publishes that version again as a new version and replaces the draft. Its configuration is checked again first.';
export const TRY_NOTE = 'A dummy run against the live guardrails. Nothing is sent or recorded.';

/** Each knowledge source's line under its switch: what's there today. */
export const KNOWLEDGE_STATE: Readonly<Record<(typeof KNOWLEDGE_CONTENT)[KnowledgeKey], string>> = {
  ready: 'Available.',
  with_trends: 'Added with role trends.',
  no_document: 'No document yet.',
};
export const knowledgeState = (key: KnowledgeKey) => KNOWLEDGE_STATE[KNOWLEDGE_CONTENT[key]];

/** A sample output for Try an output: each fails one locked guardrail. */
export const TRY_SAMPLE: Readonly<Record<AssistantKey, string>> = {
  jda: 'We’d love a young, energetic person to join the team.',
  criteria: 'Level 3: a team player who ships dashboards.',
  gather: 'The results are on example-portfolio.dev.',
};

export const guardLabel = (key: string | null | undefined) => GUARDS.find((g) => g.key === key)?.label ?? 'A guardrail';
export const modelLabel = (id: string | null | undefined) => ASSISTANT_MODELS.find((m) => m.id === id)?.label ?? 'Not on the current list';
export const sourceLabel = (key: string) => AGENT_SOURCES.find((s) => s.key === key)?.label ?? key;
export const RUN_STATUS: Readonly<Record<string, string>> = { done: 'Done', held: 'Done · items held', queued: 'Queued: daily cap reached', blocked: 'Output blocked' };

/** The masking tab's fixed lines. */
export const MASKING_RULES = [
  'The state builder rejects text that still contains a hidden term, a link or an email',
  'A rejected item is held, never sent',
] as const;
export const MASKING_EXAMPLE_NOTE = 'A labelled synthetic example, built by the same state builder that prepares every judgment. No identity.';
export const HIDDEN_TERMS_NOTE = 'Hidden terms are built from each candidate’s profile and kept on the server. They’re never sent. Counts per candidate appear here once document upload is added.';

/** An item of the server's Agent lists (operator.agentConfig payloads). */
export type AgentItem = {
  kind: string; status?: string; assistant?: string; version?: number; hasDraft?: boolean; on?: boolean; reviewMonths?: number | null;
  group?: string; switchKey?: string; modelId?: string | null; temperature?: number; maxLen?: number; instructionsText?: string;
  changeNote?: string | null; publishedAt?: number | null; rolledBackFrom?: number | null; _id?: string | null; starter?: boolean; testIndex?: number;
  testName?: string; testInput?: string; testOutput?: string; quality?: string; pass?: boolean; passed?: number; total?: number;
  startersPassed?: number; startersTotal?: number; limitKey?: string; limitValue?: number; maskedState?: string; outputBlocked?: boolean;
  guard?: string | null; maskedOutput?: string | null; createdAt?: number; sourcesRead?: number; excerptsSuggested?: number; heldCount?: number;
};

const switches = (items: readonly AgentItem[], status: string, group: string) =>
  Object.fromEntries(items.filter((i) => i.kind === 'switch' && i.status === status && i.group === group).map((i) => [i.switchKey ?? '', i.on === true]));

/**
 * The configuration with this status (`live`, `draft` or a version's `archived`) rebuilt from the server's items, for
 * display and the word-by-word compare only. `null` when there is none.
 */
export function configOf(items: readonly AgentItem[], status: string): AssistantConfig | null {
  const instructions = items.find((i) => i.kind === 'instructions' && i.status === status);
  const model = items.find((i) => i.kind === 'model' && i.status === status);
  if (!instructions || !model) return null;
  return {
    instructions: instructions.instructionsText ?? '',
    knowledge: Object.fromEntries(KNOWLEDGE_KEYS.map((k) => [k, switches(items, status, 'knowledge')[k] === true])) as Record<KnowledgeKey, boolean>,
    tools: switches(items, status, 'tool'),
    guards: switches(items, status, 'guard'),
    model: { id: model.modelId ?? '', temperature: model.temperature ?? 0, maxLen: model.maxLen ?? 0 },
  };
}

/** Test summary: "3 of 3 pass." with the starters' count. */
export function testSummary(run: { passed?: number; total?: number; startersPassed?: number; startersTotal?: number; status?: string }): string {
  const on = run.status === 'draft' ? 'the draft' : 'the live version';
  const own = (run.total ?? 0) - (run.startersTotal ?? 0);
  return `On ${on}: ${run.passed ?? 0} of ${run.total ?? 0} tests pass (starters ${run.startersPassed ?? 0} of ${run.startersTotal ?? 0}; ${own} of your own).`;
}

const when = (at: number) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
export { when };

const MESSAGES: Record<string, string> = {
  forbidden: 'Sign in with an operator account to change the agent.',
  invalid_request: 'That assistant doesn’t exist.',
  invalid_config: 'This configuration no longer passes the checks. Edit the draft and try again.',
  unknown_model: 'Choose a model on the list.',
  invalid_temperature: `Temperature must be from ${TEMPERATURE_RANGE[0]} to ${TEMPERATURE_RANGE[1]}, in steps of 0.1.`,
  invalid_max_length: `Max length must be a whole number of words from ${MAX_LENGTH_RANGE[0]} to ${MAX_LENGTH_RANGE[1]}.`,
  too_long: `Keep the instructions to ${INSTRUCTIONS_MAX.toLocaleString('en-US')} characters.`,
  person_wording: 'Instructions describe the work, never the person. Remove wording about personality, fit or appearance.',
  protected_wording: 'Remove wording about age or a protected characteristic, or a proxy for one.',
  has_link_or_email: 'Leave out links, web addresses and emails.',
  invalid_review_months: `The trend review period must be a whole number of months from ${REVIEW_MONTHS_RANGE[0]} to ${REVIEW_MONTHS_RANGE[1]}.`,
  invalid_limit: 'Each limit must be a whole number within its range.',
  no_change: 'Nothing to publish. The draft matches the live version.',
  no_draft: 'There are no draft changes.',
  note_required: 'Add a note on why this is changing.',
  note_too_long: `Keep the note to ${CONFIG_TEXT_MAX} characters.`,
  tests_failing: 'A test fails on this draft. Every test must pass before publishing.',
  already_live: 'That version is already live.',
  no_version: 'That version doesn’t exist.',
  name_required: 'Give the test a name.',
  name_too_long: `Keep the name to ${TEST_NAME_MAX} characters.`,
  input_required: 'Write an input for the test.',
  input_too_long: `Keep the input to ${TEST_INPUT_MAX} characters.`,
  no_expected_quality: 'Choose at least one expected quality.',
  too_many_tests: `An assistant holds at most ${OWN_TESTS_MAX} of your own tests. Remove one first.`,
  no_test: 'That test no longer exists.',
  request_failed: 'That action could not be completed. Try again.',
};

/** The documented opaque code in a backend error, matched whole, never a server detail. */
export function agentErrorCode(value: unknown): string {
  const data = (value as { data?: unknown } | null)?.data;
  if (typeof data === 'string' && Object.hasOwn(MESSAGES, data)) return data;
  const message = value instanceof Error ? value.message : String(value ?? '');
  // Own keys only: 'constructor' or '__proto__' in a message is not a code.
  for (const token of message.split(/[^a-z_]+/)) if (Object.hasOwn(MESSAGES, token)) return token;
  return 'request_failed';
}
export const agentErrorMessage = (value: unknown) => MESSAGES[agentErrorCode(value)]!;

/** Every error code the Agent backend reports (for the copy test). */
export const AGENT_ERROR_CODES: readonly string[] = Object.freeze(Object.keys(MESSAGES));

/** The tools and guardrails as the page lists them, locked ones marked. */
export const toolLine = (lock: 'never' | 'always' | null, description: string) =>
  lock === 'never' ? `Locked off. ${description}` : lock === 'always' ? `Locked on. ${description}` : description;
export const guardLine = (locked: boolean, description: string) => (locked ? `Locked on. ${description}` : description);

