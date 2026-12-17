import {
  ANCHOR_TEXT_MAX, CONFIG_TEXT_MAX, EVALUATION_TARGET, EXAMPLE_INPUT_MIN, QUESTION_GROUPS, THRESHOLD_BOUNDS, USAGE_LIMIT_MAX, wordDiff,
  type DiffPart, type QuestionKey,
} from '@truthboard/core';

/**
 * JM1: wording for Operator → Judgment model (prototype judgment.js `judgmentPage`). Display only: the server decides
 * every rule (who may change what, the bounds, the publish gate, the pause) and reports opaque codes, shown through
 * `judgmentErrorMessage`. Operator-neutral; no prices.
 */

export { ANCHOR_TEXT_MAX, CONFIG_TEXT_MAX, EXAMPLE_INPUT_MIN, THRESHOLD_BOUNDS, USAGE_LIMIT_MAX };

export const PROVIDERS = [
  {
    id: 'jev',
    name: 'TypeSafe System One (Jev)',
    available: true,
    reads: 'Text and images',
    batching: 'One request per question group over one masked excerpt.',
    types: 'Yes/no questions as a probability from 0 to 1; rubric questions as evidence present, then the level against five anchors.',
  },
  {
    id: 'gemini',
    name: 'Google Gemini Decision 1',
    available: false,
    reads: 'Text and images (approved text and person-free images only)',
    batching: 'All questions for a candidate in one request, over the shared masked input.',
    types: 'Yes/no and rubric questions, answered with probabilities.',
  },
] as const;
export const providerName = (id: string | null) => PROVIDERS.find((p) => p.id === id)?.name ?? 'Not on the current list';
export const PROVIDER_UNAVAILABLE = 'Not available yet. It can be chosen once its adapter is added.';
export const KEY_LINE = 'Its key is read from the server environment. It’s never entered here.';
export const PROVIDER_RULES = [
  'Both providers answer the same question set. A person makes every decision here.',
  'A change needs a note, is logged and pauses AI ratings everywhere until a new bias audit is recorded.',
] as const;

const fixed = (n: number) => n.toFixed(2);
export const THRESHOLD_RULES = [
  `Yes above ${fixed(THRESHOLD_BOUNDS.yes[0])}–${fixed(THRESHOLD_BOUNDS.yes[1])}; no below ${fixed(THRESHOLD_BOUNDS.no[0])}–${fixed(THRESHOLD_BOUNDS.no[1])}. Unsettled between them.`,
  'Unsettled always means “no evidence shown” (a gap), never a low rating.',
  'Any change is logged and pauses AI ratings everywhere until a new bias audit is recorded.',
] as const;
export const LIMIT_RULES = [
  'When the daily cap is reached, judgments wait in a queue. Nothing is guessed.',
  'Changing a limit is logged. It doesn’t change how anything is judged, so it doesn’t pause AI ratings.',
] as const;

export const JUDGE_MAY = [
  'Approved text excerpts: written work, code, and the transcript text of a talk or video',
  'Images with no person in them: screenshots of code, dashboards or demos',
  'How clearly someone explains something, judged only from their words',
] as const;
export const JUDGE_NEVER = [
  'Candidate video or audio',
  'Images or PDF pages that show a person (PDFs are judged from their text)',
  'Appearance, voice, accent, tone, enthusiasm, confidence or “presence”',
  'Age, “culture fit” or any protected characteristic',
  'Anything the candidate hasn’t approved',
  'An overall score, a ranking or a comparison between candidates',
] as const;

export const GROUP_TEXT: Record<(typeof QUESTION_GROUPS)[number]['group'], { title: string; about: string }> = {
  support: { title: 'Support', about: 'Checks that a cited excerpt backs the claim made from it.' },
  job_text: { title: 'Job text', about: 'Checks a job’s wording before it’s published.' },
  rubric: { title: 'Rubric', about: 'Reads an approved excerpt against one requirement.' },
  summary: { title: 'Summary guards', about: 'Blocks summary lines that recommend, judge, rank or name a protected characteristic.' },
};
export { QUESTION_GROUPS };

export const EVALUATION_RULES = 'Labelled synthetic examples only, never real candidate data. The starter examples ship with Truthboard, cover every question and can’t be changed. Results are simulated: no provider is called.';
export const PUBLISH_RULES = `Publishing needs a change note, every starter example passing, and your own examples at ${Math.round(EVALUATION_TARGET * 100)}% or above. It pauses AI ratings everywhere until a new bias audit is recorded.`;
// TODO(NT1): once notifications exist, publishing and model or threshold changes also send “How AI ratings work is
// changing” to company Admins and affected candidates, and the page says so. Nothing is sent or promised until then.

export const percent = (passed: number, total: number) => (total === 0 ? '0%' : `${Math.round((passed / total) * 100)}%`);
/** The run on the draft (or the live set): every starter must pass, and the operator's own examples must reach the target. */
export function evaluationSummary(run: { passed: number; total: number; startersPassed: number; startersTotal: number; meetsTarget: boolean; status: string }): string {
  const which = run.status === 'draft' ? 'the draft' : 'the live set';
  const ownPassed = run.passed - run.startersPassed;
  const ownTotal = run.total - run.startersTotal;
  const starters = `Starter examples: ${run.startersPassed} of ${run.startersTotal} pass (all must pass).`;
  const own = ownTotal === 0
    ? 'Your examples: none added.'
    : `Your examples: ${ownPassed} of ${ownTotal} pass (${percent(ownPassed, ownTotal)}; target ${Math.round(EVALUATION_TARGET * 100)}%).`;
  return `On ${which}: ${starters} ${own} ${run.meetsTarget ? 'Meets the target.' : 'Below the target.'}`;
}
export const answerLabel = (answer: string | null) => (answer === null ? '—' : /^\d$/.test(answer) ? `Level ${answer}` : answer);

/** The draft's changes against the live set, word by word: questions in order, then anchors. */
export function setChanges(
  live: { questions: Partial<Record<QuestionKey, string>>; anchors: readonly string[] },
  draft: { questions: Partial<Record<QuestionKey, string>>; anchors: readonly string[] },
): { label: string; parts: DiffPart[] }[] {
  const keys = QUESTION_GROUPS.flatMap((g) => [...g.keys]);
  const rows: { label: string; from: string; to: string }[] = [
    ...keys.map((key) => ({ label: key, from: live.questions[key] ?? '', to: draft.questions[key] ?? '' })),
    ...draft.anchors.map((to, level) => ({ label: `Anchor level ${level}`, from: live.anchors[level] ?? '', to })),
  ];
  return rows.filter((r) => r.from !== r.to).map((r) => ({ label: r.label, parts: wordDiff(r.from, r.to) }));
}

const MESSAGES: Record<string, string> = {
  forbidden: 'Sign in with an operator account to change the judgment model.',
  note_required: 'Add a note on why this is changing.',
  note_too_long: `Keep the note to ${CONFIG_TEXT_MAX} characters.`,
  unknown_provider: 'Choose a provider.',
  provider_unavailable: PROVIDER_UNAVAILABLE,
  unknown_model: 'Choose a model the provider runs.',
  no_change: 'Nothing changed.',
  not_numbers: 'Enter both thresholds as numbers.',
  too_precise: 'Use at most two decimal places.',
  yes_out_of_bounds: `Yes must be from ${fixed(THRESHOLD_BOUNDS.yes[0])} to ${fixed(THRESHOLD_BOUNDS.yes[1])}.`,
  no_out_of_bounds: `No must be from ${fixed(THRESHOLD_BOUNDS.no[0])} to ${fixed(THRESHOLD_BOUNDS.no[1])}.`,
  invalid_daily_cap: `The daily request cap must be a whole number from 1 to ${USAGE_LIMIT_MAX.toLocaleString('en-US')}.`,
  invalid_monthly_budget: `The monthly spend cap must be whole dollars from 0 to ${USAGE_LIMIT_MAX.toLocaleString('en-US')}.`,
  draft_exists: 'A draft already exists. Edit it or discard it first.',
  no_draft: 'Draft a new version first.',
  missing_question: 'Write the wording for every question.',
  question_too_long: `Keep each question to ${CONFIG_TEXT_MAX} characters.`,
  not_a_question: 'Each question must end with “?”.',
  anchors_incomplete: 'Fill in all five rubric anchors.',
  anchor_too_long: `Keep each anchor to ${ANCHOR_TEXT_MAX} characters.`,
  judges_the_person: 'The model judges the content, never the person. Remove wording about appearance, voice, age, fit or a protected characteristic.',
  no_changes: 'Nothing to publish. The draft matches the live set.',
  starters_failing: 'A starter example fails on this draft. Every starter example must pass before publishing.',
  below_target: `Your examples are below ${Math.round(EVALUATION_TARGET * 100)}%, or one no longer passes the checks. Fix the draft or the examples before publishing.`,
  too_many_examples: 'There are too many examples. Remove some first.',
  not_synthetic: 'Confirm the example is made up: synthetic examples only.',
  unknown_question: 'Choose a question.',
  input_too_short: `Write a synthetic input of at least ${EXAMPLE_INPUT_MIN} characters.`,
  input_too_long: `Keep the input to ${CONFIG_TEXT_MAX} characters.`,
  has_link_or_email: 'Synthetic examples only: leave out links, web addresses and emails.',
  has_phone_or_id: 'Synthetic examples only: leave out phone numbers and ID numbers (7 or more digits).',
  duplicate_example: 'That example is already in the set.',
  invalid_answer: 'Choose yes, no or unsettled, or a level from 0 to 4 for the rubric rating.',
  not_found: 'That example no longer exists.',
  request_failed: 'That action could not be completed. Try again.',
};

/** The documented opaque code in a backend error, matched whole, never a server detail. */
export function judgmentErrorCode(value: unknown): string {
  const data = (value as { data?: unknown } | null)?.data;
  if (typeof data === 'string' && Object.hasOwn(MESSAGES, data)) return data;
  const message = value instanceof Error ? value.message : String(value ?? '');
  // Own keys only: 'constructor' or '__proto__' in a message is not a code.
  for (const token of message.split(/[^a-z_]+/)) if (Object.hasOwn(MESSAGES, token)) return token;
  return 'request_failed';
}
export const judgmentErrorMessage = (value: unknown) => MESSAGES[judgmentErrorCode(value)]!;
