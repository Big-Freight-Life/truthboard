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
  | "subject_line_break"
  | "template_characters"
  | "subject_too_long"
  | "intro_too_long"
  | "template_link"
  | "template_required_wording"
  | "template_placeholder";

export type TemplateText = { subject: string; intro: string };

/**
 * The saved form of a subject and intro, which is also what is checked: NFKC (so full-width letters and ligatures
 * can't hide a link or wording), the subject trimmed, the intro trimmed with carriage returns removed. A line break
 * inside the subject is kept, so `templateProblem` refuses it.
 */
export function normalizeTemplate(input: { subject?: unknown; intro?: unknown }): TemplateText {
  const text = (value: unknown) => (typeof value === "string" ? value.normalize("NFKC") : "");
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
  // The subject becomes an email header: one line only.
  if (SUBJECT_LINE_BREAK.test(subject)) return "subject_line_break";
  // No control or format characters (zero-width, bidi overrides, soft hyphens); the intro may keep line feeds.
  if (HIDDEN.test(subject) || HIDDEN.test(intro.replace(/\n/g, ""))) return "template_characters";
  if (textLength(subject) > SUBJECT_MAX) return "subject_too_long";
  if (textLength(intro) > INTRO_MAX) return "intro_too_long";
  // {job} and {company} become a neutral letter first, so "{company}.com" reads as the link it will become.
  const filled = `${subject} ${intro}`.replace(/\{(?:job|company)\}/g, "x");
  if (LINK.test(filled)) return "template_link";
  if (REQUIRED_WORDING.test(filled)) return "template_required_wording";
  if (otherPlaceholder(`${subject} ${intro}`) !== null) return "template_placeholder";
  return null;
}

/** The first placeholder other than {job} and {company} in a text (to name it in the error), or null. */
export function otherPlaceholder(text: string): string | null {
  return OTHER_PLACEHOLDER.exec(text)?.[0] ?? null;
}

/** A line break in the subject: line feed, carriage return, next line, line and paragraph separators. */
const SUBJECT_LINE_BREAK = /[\n\r\u0085\u2028\u2029]/;
/**
 * Characters that can hide a dot, a space or a letter, checked after NFKC: control (Cc), format (Cf), combining marks
 * (M, including variation selectors and the combining grapheme joiner; an accent NFKC composes into its letter is
 * gone by then), lone surrogates (Cs), the line and paragraph separators, and the blank-looking Hangul fillers and
 * braille blank.
 */
const HIDDEN = /[\p{Cc}\p{Cf}\p{M}\p{Cs}\u2028\u2029\u115F\u1160\u3164\uFFA0\u2800]/u;
/**
 * A link: Truthboard adds the invite link itself (prototype `templateError`). Any `scheme://`, `mailto:`, `www.`, a
 * scheme-relative `//host`, an IPv4 address, or, structurally, a letter, digit or hyphen, a dot and a letter with no
 * space between them, in any script ("evil.click", "аррlе.com"). That also refuses "e.g." and "Node.js": an accepted
 * false positive the Admin can rephrase. Deliberately not a list of top-level domains.
 */
const LINK = new RegExp(
  [
    String.raw`\b[a-z][a-z0-9+.-]*:\/\/`,
    String.raw`\bmailto:`,
    String.raw`\bwww\.`,
    String.raw`(?:^|[\s(<"'])\/\/[a-z0-9]`,
    String.raw`\b(?:\d{1,3}\.){3}\d{1,3}\b`,
    String.raw`[\p{L}\p{N}-][.。｡]\p{L}`,
  ].join("|"),
  "iu",
);
/** Wording that says taking part is required: it is always optional (spec 6c). Any run of whitespace between words. */
const REQUIRED_WORDING = /\b(?:mandatory|compulsory|obligatory|must|(?:is|are)\s+required|required\s+to|(?:have|has)\s+to|needs?\s+to)\b/i;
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
  const lockedValues = { link: context.link, update: context.update };
  // A caller that forgets the link or the update would send a blank required line: refuse instead.
  for (const line of template.locked) {
    for (const name of ["link", "update"] as const) if (line.includes(`{${name}}`) && !lockedValues[name]?.trim()) throw new Error("missing_locked_value");
  }
  const locked = template.locked.map((line) => fill(line, { ...userText, ...lockedValues }));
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

/**
 * (I1) A short free-text field shown to people outside the company (a source link's name, a referrer's chosen name):
 * after NFKC it must hold no hidden, control or combining characters and nothing that reads as a link, by the same
 * rules as saved templates. Returns the problem, or null.
 */
export function freeTextProblem(text: string): "text_characters" | "text_link" | null {
  if (HIDDEN.test(text)) return "text_characters";
  if (LINK.test(text)) return "text_link";
  return null;
}
