import { visibleText } from "./consent";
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
// AG1 adds `assistant_model`: a model change in the evidence gathering or criteria assistant.
export const PAUSE_REASONS = Object.freeze(["provider", "model", "threshold", "question_set", "assistant_model"] as const);
export type PauseReason = (typeof PAUSE_REASONS)[number];

export type RatingStateRow = { readonly state: string; readonly on: boolean };
export type PauseRow = { readonly paused: boolean };

const DAY_MS = 86_400_000;
const LOCATION_CODES: ReadonlySet<string> = new Set(JOB_LOCATIONS.map(([code]) => code));

export function showRatings(jobStateOn: boolean, paused: boolean, optedOut: boolean): boolean {
  return jobStateOn === true && paused === false && optedOut === false;
}

export function ratingStatesOn(rows: readonly RatingStateRow[]): string[] {
  const seen = new Map<string, boolean>();
  for (const row of rows) {
    if (!LOCATION_CODES.has(row.state)) continue;
    const on = row.on === true;
    // Rows that disagree fail closed: once a state has an off row, it stays off.
    seen.set(row.state, (seen.get(row.state) ?? true) && on);
  }
  return [...seen].filter(([, on]) => on).map(([state]) => state).sort();
}

export function stateRatingsOn(onStates: readonly string[], paused: boolean, code: string): boolean {
  if (paused !== false) return false;
  return LOCATION_CODES.has(code) && onStates.includes(code);
}

export function pauseInForce(rows: readonly PauseRow[]): boolean {
  if (rows.length === 0) return false;
  return rows.length > 1 || rows[0]!.paused !== false;
}

export type RatingNote = { note: string } | { problem: "note_required" | "note_too_long" };
export function ratingNote(value: unknown, required: boolean): RatingNote {
  const note = typeof value === "string" ? visibleText(value) : "";
  if (Array.from(note).length > RATING_NOTE_MAX) return { problem: "note_too_long" };
  if (required && note === "") return { problem: "note_required" };
  return { note };
}

export type BiasAuditRecord = { auditor: string; auditedOn: number } | { problem: "auditor_required" | "auditor_too_long" | "invalid_date" | "date_in_future" | "date_before_pause" };
/** Audit dates are calendar days in UTC: `auditedOn` is that day's midnight UTC. */
export function biasAuditRecord(input: { auditor: unknown; auditedOn: unknown }, context: { pausedSince: number; now: number }): BiasAuditRecord {
  const auditor = typeof input.auditor === "string" ? visibleText(input.auditor) : "";
  if (auditor === "") return { problem: "auditor_required" };
  if (Array.from(auditor).length > AUDITOR_MAX) return { problem: "auditor_too_long" };
  const auditedOn = calendarDay(input.auditedOn);
  if (auditedOn === null) return { problem: "invalid_date" };
  if (auditedOn > startOfDay(context.now)) return { problem: "date_in_future" };
  if (auditedOn < startOfDay(context.pausedSince)) return { problem: "date_before_pause" };
  return { auditor, auditedOn };
}

function calendarDay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  // Only a real YYYY-MM-DD day prints back as itself: Date.parse rolls 2026-02-30 over to March, and any other shape
  // (a time, a slash date, extra text) either fails to parse or prints differently.
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
  return ms;
}

const startOfDay = (ms: number) => Math.floor(ms / DAY_MS) * DAY_MS;

/** The job locations, for the operator's list (codes and names). */
export const RATING_LOCATIONS: readonly (readonly [string, string])[] = JOB_LOCATIONS;
