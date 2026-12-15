/**
 * Company settings rules (E1; spec 6h; prototype settings.js). Framework-free: the backend enforces them, the web app
 * only displays what the backend returns.
 *
 * Nothing here can loosen a candidate privacy rule:
 *  - Templates: an Admin edits only the subject (up to 120 characters) and the intro (up to 600). The required lines
 *    (the invite link, "taking part is optional", "another way to show your skills", the update in its fixed wording)
 *    live here in code and are added by `composeEmail` on every send, whatever the saved text says. Saved text fills
 *    only `{job}` and `{company}`.
 *  - Defaults are bounded: 1 to 4 samples for "Enough evidence" on new jobs, and a U.S. time zone.
 */

import { MIN_SAMPLES_RANGE } from "./job";

export const TEMPLATE_KINDS = ["invite", "referral", "update"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

/** A locked line's placeholders: filled at send time from code, never from saved text. */
export type LockedPlaceholder = "{link}" | "{update}";

export type TemplateDefault = { readonly name: string; readonly subject: string; readonly intro: string; readonly locked: readonly string[] };

export const SUBJECT_MAX = 120;
export const INTRO_MAX = 600;

/** The only placeholders saved text may use. */
export const TEMPLATE_PLACEHOLDERS = ["{job}", "{company}"] as const;

export const TEMPLATES: Readonly<Record<TemplateKind, TemplateDefault>> = Object.freeze({
  invite: Object.freeze({
    name: "Invite message",
    subject: "Show the work behind your application for {job}",
    intro: "Thanks for applying for {job} at {company}.\n\nIf you'd like, you can show us work you've done: a repository, a walkthrough video or a write-up. You choose what to share, and we read the work before we see who you are.",
    locked: Object.freeze(["{link}", "Taking part is optional. Your application continues either way. If you'd like another way to show your skills, reply to this email."]),
  }),
  referral: Object.freeze({
    name: "Referral message",
    subject: "{company} invites you to show your work for {job}",
    intro: "Someone at {company} suggested we invite you to show your work for our {job} role. You choose what to share, and we read the work before we see who you are.",
    locked: Object.freeze(["{link}", "Taking part is optional. Nothing changes if you don’t. If you'd like another way to show your skills, reply to this email."]),
  }),
  update: Object.freeze({
    name: "Candidate updates",
    subject: "An update from {company} about {job}",
    intro: "Here’s an update on your application for {job} at {company}.",
    locked: Object.freeze(["{update}"]),
  }),
});

/** How the settings page names a locked line that is a placeholder. */
export const LOCKED_LABEL: Readonly<Record<LockedPlaceholder, string>> = Object.freeze({
  "{link}": "The invite link",
  "{update}": "The update, in its fixed wording",
});

/**
 * The fixed wording of each candidate update (spec 6g; prototype handoff.js `CANDIDATE_UPDATES`): a heading and a line.
 * N1 sends them; the update template's locked line is always one of these, never saved text.
 */
export const CANDIDATE_UPDATE_WORDING = Object.freeze({
  talk: Object.freeze(["We’d like to talk", "They’d like to talk with you about this role and will contact you directly."] as const),
  other: Object.freeze(["We’ve moved forward with other applicants", "They’re continuing with other applicants for this role. Your evidence and profile are unchanged."] as const),
  hold: Object.freeze(["This role is on hold", "Hiring for this role is paused. Your evidence stays as you left it."] as const),
  filled: Object.freeze(["The role was filled", "This role has been filled. Thanks for sharing your work."] as const),
});
export type CandidateUpdateCode = keyof typeof CANDIDATE_UPDATE_WORDING;

/** Why a template can't be saved. */
export type TemplateProblem =
  | "subject_missing"
  | "intro_missing"
  | "subject_too_long"
  | "intro_too_long"
  | "template_link"
  | "template_required_wording"
  | "template_placeholder";

export type TemplateText = { subject: string; intro: string };

/** The saved form of a subject and intro: the subject trimmed, the intro trimmed with carriage returns removed. */
export function normalizeTemplate(input: { subject?: unknown; intro?: unknown }): TemplateText {
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return { subject: text(input.subject).trim(), intro: text(input.intro).replace(/\r/g, "").trim() };
}

/** Length in code points, so an emoji counts once. */
export function textLength(text: string): number {
  return [...text].length;
}

/** The first problem with a normalized subject and intro, or null when it can be saved. */
export function templateProblem(text: TemplateText): TemplateProblem | null {
  const { subject, intro } = text;
  if (!subject) return "subject_missing";
  if (!intro) return "intro_missing";
  if (textLength(subject) > SUBJECT_MAX) return "subject_too_long";
  if (textLength(intro) > INTRO_MAX) return "intro_too_long";
  if (LINK.test(`${subject} ${intro}`)) return "template_link";
  if (REQUIRED_WORDING.test(`${subject} ${intro}`)) return "template_required_wording";
  if (otherPlaceholder(`${subject} ${intro}`) !== null) return "template_placeholder";
  return null;
}

/** The first placeholder other than {job} and {company} in a text (to name it in the error), or null. */
export function otherPlaceholder(text: string): string | null {
  return OTHER_PLACEHOLDER.exec(text)?.[0] ?? null;
}

/** A link: Truthboard adds the invite link itself (prototype `templateError`). */
const LINK = /https?:\/\/|www\./i;
/** Wording that says taking part is required: it is always optional (spec 6c). */
const REQUIRED_WORDING = /\b(mandatory|you must|is required|are required|required to|have to)\b/i;
/** Any placeholder other than {job} and {company}. */
const OTHER_PLACEHOLDER = /\{(?!job\}|company\})[^}]*\}/;

/** Fills `{name}` placeholders from `values` in one pass, so a filled value is never filled again. */
function fill(text: string, values: Readonly<Record<string, string | undefined>>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.prototype.hasOwnProperty.call(values, name) ? values[name] ?? "" : whole));
}

export type EmailContext = { job: string; company: string; link?: string; update?: string };
export type ComposedEmail = { subject: string; intro: string; locked: string[]; body: string };

/**
 * One composer for every employer-sent message. `saved` (or the default) gives the subject and intro, filled with
 * `{job}` and `{company}` only; the locked lines always come from `TEMPLATES` and are always added.
 */
export function composeEmail(kind: TemplateKind, context: EmailContext, saved?: TemplateText | null): ComposedEmail {
  const template = TEMPLATES[kind];
  const userText = { job: context.job, company: context.company };
  const subject = fill(saved?.subject || template.subject, userText);
  const intro = fill(saved?.intro || template.intro, userText);
  const locked = template.locked.map((line) => fill(line, { ...userText, link: context.link, update: context.update }));
  return { subject, intro, locked, body: [intro, ...locked].join("\n\n") };
}

/** U.S. time zones a company can choose (prototype settings.js `TIME_ZONES`): value and label. */
export const TIME_ZONES = Object.freeze([
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
] as const);
export type TimeZone = (typeof TIME_ZONES)[number][0];
export const DEFAULT_TIME_ZONE: TimeZone = "America/Chicago";

/** Whether a value is one of the U.S. time zones. */
export function isTimeZone(value: unknown): value is TimeZone {
  return TIME_ZONES.some(([zone]) => zone === value);
}

/** The label of a time zone ("Central"), or the value itself when unknown. */
export function timeZoneLabel(value: string): string {
  return TIME_ZONES.find(([zone]) => zone === value)?.[1] ?? value;
}

export type DefaultsProblem = "min_samples_invalid" | "time_zone_invalid";

/** The first problem with company defaults, or null. */
export function defaultsProblem(input: { minSamples: unknown; timeZone: unknown }): DefaultsProblem | null {
  const n = input.minSamples;
  if (typeof n !== "number" || !Number.isInteger(n) || n < MIN_SAMPLES_RANGE[0] || n > MIN_SAMPLES_RANGE[1]) return "min_samples_invalid";
  if (!isTimeZone(input.timeZone)) return "time_zone_invalid";
  return null;
}
