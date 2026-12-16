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
  if (!Object.prototype.hasOwnProperty.call(TRANSITIONS, action)) return null;
  const to = TRANSITIONS[action];
  return Object.prototype.hasOwnProperty.call(to, state) ? to[state]! : null;
}

export const isEditableRequest = (state: JobRequestState): boolean => (EDITABLE_REQUEST_STATES as readonly string[]).includes(state);
export const isOpenRequest = (state: JobRequestState): boolean => (OPEN_REQUEST_STATES as readonly string[]).includes(state);
export const isRestartableRequest = (state: JobRequestState): boolean => (RESTARTABLE_REQUEST_STATES as readonly string[]).includes(state);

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
  const m = DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || y > 2100) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/**
 * Checks a draft as the editor sends it and returns what the server stores. A draft may be incomplete (no reason yet,
 * no pay, a blank suggestion, person wording): those are findings that block sending, not saving. What can't be stored
 * at all (too long, not a U.S. location, not a date, a number out of range) is refused here.
 */
export function checkRequestFields(input: JobRequestFields): { fields: JobRequestFields } | { problem: JobRequestFieldsProblem } {
  const title = visibleText(String(input.title ?? ""));
  if (length(title) > MAX_JOB_TITLE) return { problem: "title_too_long" };
  const reason = paragraph(input.reason);
  if (length(reason) > REQUEST_REASON_MAX) return { problem: "reason_too_long" };
  if (input.headcount !== null && !isWhole(input.headcount, 0, MAX_OPENINGS)) return { problem: "headcount_invalid" };
  const start = String(input.start ?? "").trim();
  if (start !== "" && !validStartDate(start)) return { problem: "start_invalid" };
  if (typeof input.location !== "string" || !LOCATION_CODES.has(input.location)) return { problem: "location_invalid" };
  const city = visibleText(String(input.city ?? ""));
  if (length(city) > MAX_JOB_CITY) return { problem: "city_too_long" };
  for (const pay of [input.payMin, input.payMax]) if (pay !== null && !isWhole(pay, 0, MAX_PAY)) return { problem: "pay_invalid" };
  if (!(PAY_PERIODS as readonly string[]).includes(input.payPeriod)) return { problem: "pay_period_invalid" };
  const raw = Array.isArray(input.suggestions) ? input.suggestions : [];
  if (raw.length > MAX_OWN_REQUIREMENTS) return { problem: "too_many_suggestions" };
  const suggestions: RequestSuggestion[] = [];
  for (const s of raw) {
    const name = visibleText(String(s?.name ?? ""));
    const evidence = visibleText(String(s?.evidence ?? ""));
    if (length(name) > MAX_REQUIREMENT_NAME || length(evidence) > MAX_REQUIREMENT_EVIDENCE) return { problem: "suggestion_too_long" };
    suggestions.push({ name, evidence });
  }
  return { fields: { title, reason, headcount: input.headcount, start, location: input.location, city, payMin: input.payMin, payMax: input.payMax, payPeriod: input.payPeriod, suggestions } };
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
  const out: RequestFinding[] = [];
  const add = (id: string, text: string) => out.push({ id, text });
  const title = visibleText(String(f.title ?? ""));
  const reason = paragraph(f.reason);
  if (!title) add("title", "Add the role title.");
  if (!reason) add("why", "Say why the role is needed.");
  else if (length(reason) > REQUEST_REASON_MAX) add("why-long", `Keep the reason to ${REQUEST_REASON_MAX} characters.`);
  const hit = personWording(title) ?? personWording(reason);
  if (hit) add("why-person", `${personText(hit)} Describe the work the role needs.`);
  if (!isWhole(f.headcount, 1, MAX_OPENINGS)) add("headcount", "Enter a headcount of one or more.");
  if (!validStartDate(String(f.start ?? ""))) add("start", "Choose a target start date.");
  if (!LOCATION_CODES.has(f.location)) add("loc", "Choose a U.S. state for the role.");
  if (!isWhole(f.payMin, 1, MAX_PAY) || !isWhole(f.payMax, 1, MAX_PAY) || f.payMax < f.payMin) add("pay", "Enter a pay range: both amounts, with the maximum at least the minimum.");
  const rs = Array.isArray(f.suggestions) ? f.suggestions : [];
  if (rs.length > MAX_OWN_REQUIREMENTS) add("req-max", `Suggest up to ${MAX_OWN_REQUIREMENTS} of your own requirements.`);
  rs.forEach((q, i) => {
    const label = `Requirement ${i + 1}`;
    const name = visibleText(String(q?.name ?? ""));
    const evidence = visibleText(String(q?.evidence ?? ""));
    if (!name) add(`req-name-${i}`, `${label} needs a short name.`);
    else if (!evidence) add(`req-desc-${i}`, `${label} needs a line on what evidence shows it.`);
    const qHit = personWording(name) ?? personWording(evidence);
    if (qHit) add(`req-person-${i}`, `${label} uses “${qHit.word}”, which is about ${qHit.what}, not the work.`);
  });
  const names = [...CORE_REQUIREMENTS.map((c) => c.name), ...rs.map((q) => String(q?.name ?? ""))].map(nameKey).filter(Boolean);
  if (new Set(names).size < names.length) add("req-dup", "Make each requirement distinct from the others and from the core four.");
  return out;
}

export type NewRequestProblem = "title_required" | "title_too_long" | "title_person_wording";

/** A new request starts from its title alone (prototype `rqNew`): required, within the title limit, about the work. */
export function checkNewRequestTitle(raw: string): { title: string } | { problem: NewRequestProblem; hit?: PersonHit } {
  const title = visibleText(String(raw ?? ""));
  if (!title) return { problem: "title_required" };
  if (length(title) > MAX_JOB_TITLE) return { problem: "title_too_long" };
  const hit = personWording(title);
  if (hit) return { problem: "title_person_wording", hit };
  return { title };
}

export type DecisionNoteProblem = "note_required" | "note_too_long" | "note_person_wording";

/** Asking for changes and declining need a note the author reads; it is held to the person-wording check too. */
export function checkDecisionNote(raw: string): { note: string } | { problem: DecisionNoteProblem; hit?: PersonHit } {
  const note = paragraph(raw);
  if (!note) return { problem: "note_required" };
  if (length(note) > REQUEST_NOTE_MAX) return { problem: "note_too_long" };
  const hit = personWording(note);
  if (hit) return { problem: "note_person_wording", hit };
  return { note };
}

const money = (n: number) => `$${n.toLocaleString("en-US")}`;

/** "$90,000 to $115,000 a year", or "" while the range is incomplete (prototype `rqPay`). */
export function requestPayLabel(payMin: number | null, payMax: number | null, payPeriod: PayPeriod): string {
  if (!payMin || !payMax) return "";
  return `${money(payMin)} to ${money(payMax)} ${payPeriod === "hour" ? "an hour" : "a year"}`;
}

/**
 * The draft job an approved request becomes (prototype `rqCreateJob`): the request's title; its reason, location and
 * pay as the description; its location, pay and headcount; the core four plus the suggestions, emphasis spread evenly;
 * full-time and hybrid until the recruiter edits it. Only for a request with no findings.
 */
export function jobFromRequest(f: JobRequestFields, minSamples: number): JobContentInput {
  const city = visibleText(String(f.city ?? ""));
  const description = `${paragraph(f.reason)}\n\n${jobLocationLabel(f.location, city)}\nPay range: ${requestPayLabel(f.payMin, f.payMax, f.payPeriod)}.`;
  const own = f.suggestions.slice(0, MAX_OWN_REQUIREMENTS);
  const kinds = [...CORE_REQUIREMENTS.map(() => "core" as const), ...own.map(() => "own" as const)];
  const weights = balancedWeights(kinds);
  return {
    title: visibleText(f.title), description, location: f.location, city, employmentType: "Full-time", workMode: "Hybrid",
    payMin: f.payMin, payMax: f.payMax, payPeriod: f.payPeriod, openings: f.headcount ?? 1, minSamples,
    requirements: [
      ...CORE_REQUIREMENTS.map((c, i) => ({ kind: "core" as const, key: c.key, weight: weights[i]! })),
      ...own.map((s, i) => ({ kind: "own" as const, name: visibleText(s.name), evidence: visibleText(s.evidence), weight: weights[CORE_REQUIREMENTS.length + i]! })),
    ],
  };
}

/** The person-wording message shared by every request check: "“young” is about age, not the work." */
export function personWordingText(hit: PersonHit): string {
  return personText(hit);
}

/** What the page says when a new request's title is refused (prototype `rqNew`). */
export function newRequestTitleMessage(problem: NewRequestProblem, hit?: PersonHit): string {
  if (problem === "title_required") return "Enter a role title.";
  if (problem === "title_too_long") return `Keep the title to ${MAX_JOB_TITLE} characters.`;
  return hit ? `${personText(hit)} Name the role instead.` : "Name the role instead.";
}

/** What the page says when a decision note is refused (prototype `rqDecide`). */
export function decisionNoteMessage(choice: "changes" | "decline", problem: DecisionNoteProblem, hit?: PersonHit): string {
  if (problem === "note_required") return choice === "changes" ? "Say what should change." : "Add a reason for declining.";
  if (problem === "note_too_long") return `Keep the note to ${REQUEST_NOTE_MAX} characters.`;
  return hit ? personText(hit) : "Describe the work, not the person.";
}
