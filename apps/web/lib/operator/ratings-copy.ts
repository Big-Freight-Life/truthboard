import { AUDITOR_MAX, RATING_LOCATIONS, RATING_NOTE_MAX, type PauseReason } from '@truthboard/core';

/**
 * CP1: wording for Operator → AI ratings by state (prototype judgment.js `aiStatesPage`, `recordReaudit`). Display only:
 * the server decides every rule (who may change the list, the required note, the pause, the audit date) and reports
 * opaque codes, shown through `ratingsErrorMessage`. Operator-neutral.
 */

export { AUDITOR_MAX, RATING_NOTE_MAX };

const NAMES = new Map<string, string>(RATING_LOCATIONS.map(([code, name]) => [code, name]));
/** A location's name; an unknown code is shown as itself. */
export const stateName = (code: string) => NAMES.get(code) ?? code;

/** Why ratings are paused: the change the judgment model's settings (or, AG1, an Agent assistant's model) made. */
export const PAUSE_REASON_TEXT: Record<PauseReason, string> = {
  provider: 'the AI provider changed',
  model: 'the model changed',
  threshold: 'a rating threshold changed',
  question_set: 'the question set changed',
  assistant_model: 'an Agent assistant’s model changed',
};

const day = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** The page's summary line (prototype: "On in …. Everywhere else, people read the evidence with no rating."). */
export function onSummary(onStates: readonly string[], paused: boolean): string {
  if (paused) return 'AI ratings are paused everywhere until a new bias audit is recorded. People read the evidence with no rating.';
  if (onStates.length === 0) return 'AI ratings are off in every state. People read the evidence with no rating.';
  return `On in ${onStates.map(stateName).join(', ')}. Everywhere else, people read the evidence with no rating.`;
}

/** The bias audit section's status line. */
export function pauseText(pause: { paused: boolean; pauseReason: PauseReason | null; pausedSince: number | null; auditedOn: number | null }): string {
  if (pause.paused) {
    const why = pause.pauseReason ? ` because ${PAUSE_REASON_TEXT[pause.pauseReason]}` : '';
    const since = pause.pausedSince !== null ? ` on ${day(pause.pausedSince)}` : '';
    return `Paused${since}${why}. AI ratings stay off in every state until a new bias audit is recorded here.`;
  }
  return pause.auditedOn !== null ? `Not paused. The latest bias audit recorded is dated ${day(pause.auditedOn)}.` : 'Not paused. No bias audit has been recorded here yet.';
}

/** A state's AI ratings cell: on, on but paused, or off. */
export const stateStatus = (on: boolean, paused: boolean) => (on ? (paused ? 'On, paused' : 'On') : 'Off');

/** What turning a state on does and needs (prototype `jdLocked` lines). */
export const TURN_ON_RULES = [
  'Needs a note: who signed off for the state, and the memo reference. The note is kept with the change and in the audit log.',
  'Not available while AI ratings are paused.',
  'Logged. Jobs in the state show AI ratings straight away.',
  // TODO(NT1): the prototype sends material-change notices (company Admins and the candidates shared with a job in the
  // state) when a state is turned on. Nothing is sent until NT1 adds notifications.
] as const;

export const PAUSED_TURN_ON = 'AI ratings are paused. Record a new bias audit before turning a state on.';
export const AUDIT_RULES = 'Record who carried out the audit and the date it was completed. The date can’t be before the pause began or in the future. Logged.';

const MESSAGES: Record<string, string> = {
  forbidden: 'Sign in with an operator account to change AI ratings.',
  unknown_state: 'Choose a state.',
  note_required: 'Add a note: who signed off and why.',
  note_too_long: `Keep the note to ${RATING_NOTE_MAX} characters.`,
  ratings_paused: PAUSED_TURN_ON,
  already_on: 'AI ratings are already on in that state.',
  already_off: 'AI ratings are already off in that state.',
  no_audit_pending: 'No audit is pending: AI ratings aren’t paused.',
  auditor_required: 'Name who carried out the audit.',
  auditor_too_long: `Keep the auditor’s name to ${AUDITOR_MAX} characters.`,
  invalid_date: 'Enter the audit date.',
  date_in_future: 'The audit date can’t be in the future.',
  date_before_pause: 'The audit date can’t be before the pause began: record an audit carried out since then.',
  request_failed: 'That action could not be completed. Try again.',
};

/** The documented opaque code in a backend error, matched whole, never a server detail. */
export function ratingsErrorCode(value: unknown): string {
  const data = (value as { data?: unknown } | null)?.data;
  if (typeof data === 'string' && data in MESSAGES) return data;
  const message = value instanceof Error ? value.message : String(value ?? '');
  for (const token of message.split(/[^a-z_]+/)) if (token in MESSAGES) return token;
  return 'request_failed';
}
export const ratingsErrorMessage = (value: unknown) => MESSAGES[ratingsErrorCode(value)]!;
