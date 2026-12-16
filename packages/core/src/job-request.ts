import { visibleText } from "./consent";
import {
  CORE_REQUIREMENTS, JOB_LOCATIONS, MAX_JOB_CITY, MAX_JOB_TITLE, MAX_OPENINGS, MAX_OWN_REQUIREMENTS, MAX_PAY, MAX_REQUIREMENT_EVIDENCE, MAX_REQUIREMENT_NAME,
  PAY_PERIODS, balancedWeights, jobLocationLabel, personWording, type JobContentInput, type PayPeriod, type PersonHit,
} from "./job";

/**
 * Job requests (build plan Q1, spec 6d; prototype requisitions.js): a hiring manager asks for a role, an Admin (or the
 * named approver) decides, and an approved request becomes one unpublished draft job pre-filled from it. Requests are
 * employer-internal: they hold no candidate data and nothing here reaches a candidate. Pure rules: the server stores
 * and authorizes, the page shows what these say.
 */

/** The request states (spec 6d). */
export const JOB_REQUEST_STATES = Object.freeze(["draft", "submitted", "changes", "approved", "declined", "withdrawn"] as const);
export type JobRequestState = (typeof JOB_REQUEST_STATES)[number];

/** What moves a request: the author submits or withdraws; a decider approves, asks for changes or declines. */
export const JOB_REQUEST_ACTIONS = Object.freeze(["submit", "approve", "changes", "decline", "withdraw"] as const);
export type JobRequestAction = (typeof JOB_REQUEST_ACTIONS)[number];

/** Open: the author may still withdraw it. */
export const OPEN_REQUEST_STATES = Object.freeze(["draft", "submitted", "changes"] as const);
/** The author edits a draft, or a request sent back for changes. */
export const EDITABLE_REQUEST_STATES = Object.freeze(["draft", "changes"] as const);
/** Never reopened: the author starts a new linked draft from it instead, so each decision stays on record. */
export const RESTARTABLE_REQUEST_STATES = Object.freeze(["declined", "withdrawn"] as const);

const TRANSITIONS: Readonly<Record<JobRequestAction, Readonly<Partial<Record<JobRequestState, JobRequestState>>>>> = Object.freeze({
  submit: Object.freeze({ draft: "submitted", changes: "submitted" }),
  approve: Object.freeze({ submitted: "approved" }),
  changes: Object.freeze({ submitted: "changes" }),
  decline: Object.freeze({ submitted: "declined" }),
  withdraw: Object.freeze({ draft: "withdrawn", submitted: "withdrawn", changes: "withdrawn" }),
});

/** The state an action moves a request to, or `null` when the action isn't allowed from that state. */
export function nextRequestState(state: JobRequestState, action: JobRequestAction): JobRequestState | null {
  throw new Error("Q1: not built yet");
}

export const isEditableRequest = (state: JobRequestState): boolean => { throw new Error("Q1: not built yet"); };
export const isOpenRequest = (state: JobRequestState): boolean => { throw new Error("Q1: not built yet"); };
export const isRestartableRequest = (state: JobRequestState): boolean => { throw new Error("Q1: not built yet"); };

/** Why the role is needed, at most this many characters (prototype RQ_WHY_MAX). */
export const REQUEST_REASON_MAX = 600;
/** A decision note (ask for changes, decline), at most this many characters. */
export const REQUEST_NOTE_MAX = 400;

/** A suggested requirement: a short name and a line on what evidence shows it (the job editor's own-requirement rules). */
export interface RequestSuggestion {
  name: string;
  evidence: string;
}

/** What the hiring manager writes. `start` is a date (YYYY-MM-DD) or empty; `headcount` and pay may be unset. */
export interface JobRequestFields {
  title: string;
  reason: string;
  headcount: number | null;
  start: string;
  location: string;
  city: string;
  payMin: number | null;
  payMax: number | null;
  payPeriod: PayPeriod;
  suggestions: RequestSuggestion[];
}

export type JobRequestFieldsProblem =
  | "title_too_long" | "reason_too_long" | "headcount_invalid" | "start_invalid" | "location_invalid" | "city_too_long" | "pay_invalid"
  | "pay_period_invalid" | "too_many_suggestions" | "suggestion_too_long";

const LOCATION_CODES = new Set(JOB_LOCATIONS.map(([code]) => code));
const length = (s: string) => Array.from(s).length;
const isWhole = (n: unknown, lo: number, hi: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= lo && n <= hi;
/** Multi-line text as stored: NFKC, invisible characters removed, trimmed; line breaks kept. */
const paragraph = (s: unknown) => String(s ?? "").normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "").trim();
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date written YYYY-MM-DD, in years 2000 to 2100. */
export function validStartDate(value: string): boolean {
  throw new Error("Q1: not built yet");
}

/**
 * Checks a draft as the editor sends it and returns what the server stores. A draft may be incomplete (no reason yet,
 * no pay, a blank suggestion, person wording): those are findings that block sending, not saving. What can't be stored
 * at all (too long, not a U.S. location, not a date, a number out of range) is refused here.
 */
export function checkRequestFields(input: JobRequestFields): { fields: JobRequestFields } | { problem: JobRequestFieldsProblem } {
  throw new Error("Q1: not built yet");
}

/** Something that has to be true before a request is sent or approved (prototype `rqFindings`). */
export interface RequestFinding {
  id: string;
  text: string;
}

const personText = (hit: PersonHit) => `“${hit.word}” is about ${hit.what}, not the work.`;
/** Names as compared for "distinct": what a reader sees, lower-cased, runs of whitespace as one space. */
const nameKey = (s: string) => visibleText(s).toLowerCase().replace(/\s+/g, " ");

/**
 * What blocks sending a request for approval, and approving it (prototype `rqFindings`): the same rules as the job
 * editor for requirements, and the person-wording check on the title, the reason and every suggestion.
 */
export function requestFindings(f: JobRequestFields): RequestFinding[] {
  throw new Error("Q1: not built yet");
}

export type NewRequestProblem = "title_required" | "title_too_long" | "title_person_wording";

/** A new request starts from its title alone (prototype `rqNew`): required, within the title limit, about the work. */
export function checkNewRequestTitle(raw: string): { title: string } | { problem: NewRequestProblem; hit?: PersonHit } {
  throw new Error("Q1: not built yet");
}

export type DecisionNoteProblem = "note_required" | "note_too_long" | "note_person_wording";

/** Asking for changes and declining need a note the author reads; it is held to the person-wording check too. */
export function checkDecisionNote(raw: string): { note: string } | { problem: DecisionNoteProblem; hit?: PersonHit } {
  throw new Error("Q1: not built yet");
}

const money = (n: number) => `$${n.toLocaleString("en-US")}`;

/** "$90,000 to $115,000 a year", or "" while the range is incomplete (prototype `rqPay`). */
export function requestPayLabel(payMin: number | null, payMax: number | null, payPeriod: PayPeriod): string {
  throw new Error("Q1: not built yet");
}

/**
 * The draft job an approved request becomes (prototype `rqCreateJob`): the request's title; its reason, location and
 * pay as the description; its location, pay and headcount; the core four plus the suggestions, emphasis spread evenly;
 * full-time and hybrid until the recruiter edits it. Only for a request with no findings.
 */
export function jobFromRequest(f: JobRequestFields, minSamples: number): JobContentInput {
  throw new Error("Q1: not built yet");
}

/** The person-wording message shared by every request check: "“young” is about age, not the work." */
export function personWordingText(hit: PersonHit): string {
  throw new Error("Q1: not built yet");
}

/** What the page says when a new request's title is refused (prototype `rqNew`). */
export function newRequestTitleMessage(problem: NewRequestProblem, hit?: PersonHit): string {
  throw new Error("Q1: not built yet");
}

/** What the page says when a decision note is refused (prototype `rqDecide`). */
export function decisionNoteMessage(choice: "changes" | "decline", problem: DecisionNoteProblem, hit?: PersonHit): string {
  throw new Error("Q1: not built yet");
}
