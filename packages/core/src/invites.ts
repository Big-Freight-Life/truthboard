/**
 * I1: employer invites, sources and referrals (spec 6c; prototype invite.js and sources.js).
 *
 *  - One invite per job. The plain link is for the ATS auto-reply; tagged source links and personal referral links
 *    open the same invite for the same job. A link works only while the job is published and the company approved.
 *  - Counts only: each link keeps opened, started and shared tallies, never who used it.
 *  - Small-count suppression (minimum 3): a shared count is hidden for any row where fewer than 3 people started; if
 *    exactly one row is hidden, the smallest shown row is hidden too, so the hidden one can't be worked out from the
 *    total. A referrer sees their own counts only once 3 people opened the link, and its shared count only once 3
 *    started.
 */

import { freeTextProblem, textLength } from "./settings";

export const SMALL_COUNT_MIN = 3;

/** Tagged source links a recruiter can add next to the plain (ATS) link. */
export const SOURCE_KINDS = ["board", "careers", "event"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type InviteLinkKind = "ats" | SourceKind | "referral";

export const LINK_KIND_LABEL: Readonly<Record<InviteLinkKind, string>> = Object.freeze({
  ats: "ATS auto-reply",
  board: "Job board posting",
  careers: "Careers page",
  event: "Event",
  referral: "Team referrals",
});

/** Tagged source links per job (the plain link and referral links are not counted). */
export const MAX_SOURCE_LINKS = 20;
export const MAX_LINK_LABEL = 60;
export const MAX_REFERRER_NAME = 60;
/** Applicant addresses per "Email applicants" send. */
export const MAX_INVITE_EMAILS = 200;

export type InviteTally = { opened: number; started: number; shared: number };

/** A link opens the invite only for a published job at an approved company. */
export function inviteLive(job: { status: string } | null, company: { status: string } | null): boolean {
  return !!job && !!company && job.status === "published" && company.status === "approved";
}

/**
 * Which rows hide their shared count (prototype `srcGuard`): any row with 1 or 2 starts; and if that hides exactly one
 * row, the shown row with the fewest starts (above zero) as well. A row nobody started shares nothing, so it stays.
 */
export function hiddenShared(rows: readonly { started: number }[]): boolean[] {
  const hide = rows.map((r) => r.started > 0 && r.started < SMALL_COUNT_MIN);
  if (hide.filter(Boolean).length === 1) {
    let next = -1;
    rows.forEach((r, i) => {
      if (!hide[i] && r.started > 0 && (next === -1 || r.started < rows[next]!.started)) next = i;
    });
    if (next !== -1) hide[next] = true;
  }
  return hide;
}

/** What a referrer may see about their own link: nothing below 3 opened, and the shared count only from 3 started. */
export type ReferrerView = { ready: false } | { ready: true; opened: number; started: number; shared: number | null };

export function referrerView(tally: InviteTally): ReferrerView {
  if (tally.opened < SMALL_COUNT_MIN) return { ready: false };
  return { ready: true, opened: tally.opened, started: tally.started, shared: tally.started >= SMALL_COUNT_MIN ? tally.shared : null };
}

export type LinkLabelProblem = "label_too_long" | "label_characters" | "label_link";

/** A source link's optional name, normalized (NFKC, trimmed); empty is allowed. */
export function sourceLabel(raw: unknown): { label: string } | { problem: LinkLabelProblem } {
  const label = typeof raw === "string" ? raw.normalize("NFKC").trim() : "";
  if (textLength(label) > MAX_LINK_LABEL) return { problem: "label_too_long" };
  const text = freeTextProblem(label);
  if (text) return { problem: text === "text_link" ? "label_link" : "label_characters" };
  return { label };
}

export type ReferrerNameProblem = "name_missing" | "name_too_long" | "name_characters" | "name_link";

/** The name a referrer chooses to show to people they refer (1 to 60 characters, plain text). */
export function referrerName(raw: unknown): { name: string } | { problem: ReferrerNameProblem } {
  const name = typeof raw === "string" ? raw.normalize("NFKC").trim() : "";
  if (!name) return { problem: "name_missing" };
  if (textLength(name) > MAX_REFERRER_NAME) return { problem: "name_too_long" };
  const text = freeTextProblem(name);
  if (text) return { problem: text === "text_link" ? "name_link" : "name_characters" };
  return { name };
}

export type ApplicantEmailsProblem = "emails_missing" | "emails_invalid" | "emails_too_many";

/**
 * An entry looks like email: one "@" with something before it, and a dot inside the domain (not first or last). Plain
 * string checks, not a pattern, so a long crafted entry can't make it slow. Entries never hold spaces (split on them).
 */
function looksLikeEmail(entry: string): boolean {
  const at = entry.indexOf("@");
  if (at < 1 || at !== entry.lastIndexOf("@")) return false;
  return entry.slice(at + 2, -1).includes(".");
}

/**
 * The applicant addresses pasted into "Email applicants" (prototype `invite-email-form`): split on spaces, commas and
 * semicolons, lowercased and de-duplicated. A refusal never carries the pasted text (it could reach logs): only
 * `positions`, the 1-based places of up to three entries that don't look like email (counted as pasted, before
 * duplicates are dropped), and `badCount`, how many entries don't.
 */
export function applicantEmails(raw: unknown): { emails: string[] } | { problem: ApplicantEmailsProblem; positions: number[]; badCount: number } {
  const text = typeof raw === "string" ? raw : "";
  const entries = text.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!entries.length) return { problem: "emails_missing", positions: [], badCount: 0 };
  const bad: number[] = [];
  entries.forEach((e, i) => {
    if (!looksLikeEmail(e)) bad.push(i + 1);
  });
  if (bad.length) return { problem: "emails_invalid", positions: bad.slice(0, 3), badCount: bad.length };
  const emails = [...new Set(entries)];
  if (emails.length > MAX_INVITE_EMAILS) return { problem: "emails_too_many", positions: [], badCount: 0 };
  return { emails };
}

export type ShareProblem = "no_approved_sample" | "sharing_choices_needed";

/** A candidate shares with an invited job only with at least one approved sample and their sharing choices confirmed. */
export function shareProblem(input: { approvedSamples: number; readyForEmployers: boolean }): ShareProblem | null {
  if (!input.readyForEmployers) return "sharing_choices_needed";
  if (input.approvedSamples < 1) return "no_approved_sample";
  return null;
}
