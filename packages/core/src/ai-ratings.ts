import { JOB_LOCATIONS } from "./job";

/**
 * CP1: the AI ratings switch (spec 8.5 C10, rev 9; prototype data.js `ratingsOn`, `ratingsPaused`, `LOCS` and
 * requirements.js `showRatings`). Pure rules only; the server keeps the operator's states list (`ratingStates`) and the
 * one audit pause (`aiPause`) and passes them in.
 *
 * CONTRACT (published before the implementation):
 *  - `showRatings(jobStateOn, paused, optedOut)` is the one rule every rating surface reads: AI ratings show only when
 *    the job's state has them on, no audit pause is in force, and the candidate hasn't asked to be considered without
 *    AI ratings. Anything else, including a value that isn't exactly a boolean, means the evidence-by-requirement view.
 *  - `ratingStatesOn(rows)`: the states with AI ratings on, from the operator's rows. A code that isn't a job location
 *    is ignored, and a state with rows that disagree (one on, one off) is off: unknown or conflicting fails closed.
 *  - `stateRatingsOn(onStates, paused, code)`: whether a job in `code` has AI ratings on. An unknown code is off; any
 *    pause turns every state off.
 *  - `pauseInForce(rows)`: no row means no pause; one row is paused unless it says exactly `paused: false`; two or more
 *    rows (which only a bug could write) count as paused.
 *  - `ratingNote`: the note an operator must give to turn a state on (who signed off and why): visible text, at most
 *    `RATING_NOTE_MAX` characters. Turning one off takes an optional note.
 *  - `biasAuditRecord`: what lifts a pause: who audited (visible text, at most `AUDITOR_MAX`) and the audit date
 *    (`YYYY-MM-DD`), which can't be in the future or before the day the pause began.
 */

export const RATING_NOTE_MAX = 300;
export const AUDITOR_MAX = 120;
/** Why ratings are paused: a change JM1 makes to how ratings work (provider, model, threshold or question set). */
export const PAUSE_REASONS = Object.freeze(["provider", "model", "threshold", "question_set"] as const);
export type PauseReason = (typeof PAUSE_REASONS)[number];

export type RatingStateRow = { readonly state: string; readonly on: boolean };
export type PauseRow = { readonly paused: boolean };

export function showRatings(_jobStateOn: boolean, _paused: boolean, _optedOut: boolean): boolean {
  return false;
}

export function ratingStatesOn(_rows: readonly RatingStateRow[]): string[] {
  return [];
}

export function stateRatingsOn(_onStates: readonly string[], _paused: boolean, _code: string): boolean {
  return false;
}

export function pauseInForce(_rows: readonly PauseRow[]): boolean {
  return true;
}

export type RatingNote = { note: string } | { problem: "note_required" | "note_too_long" };
export function ratingNote(_value: unknown, _required: boolean): RatingNote {
  return { problem: "note_required" };
}

export type BiasAuditRecord = { auditor: string; auditedOn: number } | { problem: "auditor_required" | "auditor_too_long" | "invalid_date" | "date_in_future" | "date_before_pause" };
export function biasAuditRecord(_input: { auditor: unknown; auditedOn: unknown }, _context: { pausedSince: number; now: number }): BiasAuditRecord {
  return { problem: "invalid_date" };
}

/** The job locations, for the operator's list (codes and names). */
export const RATING_LOCATIONS: readonly (readonly [string, string])[] = JOB_LOCATIONS;
