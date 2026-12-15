/**
 * Policy versions and re-consent (spec 14.4; build plan RC1; prototype claims.js "re-consent").
 *
 * The operator publishes versions of two policies: the privacy notice and candidate terms (candidates) and the employer
 * terms (employer users: Admins, Recruiters, hiring managers). The newest published version of a policy is the current
 * one, in force from the moment it is published; its effective date is shown, not enforced. A person whose last
 * acceptance isn't the current version accepts it before continuing. Until a candidate does, employers can't see them;
 * until an employer user does, the server refuses their employer operations. Before a policy's first version is
 * published nobody is asked. Acceptance is always an explicit action, never pre-selected.
 *
 * These are the operator's documents. The consent points (consent.ts) are Truthboard's own text, versioned in code and
 * accepted separately (spec 5 step 2: consent is separate from the terms); both are needed to be visible.
 */

export const POLICY_KINDS = Object.freeze(["candidate", "employer"] as const);
export type PolicyKind = (typeof POLICY_KINDS)[number];

/** How each policy is named (prototype `POL_AUD`). */
export const POLICY_TITLE: Readonly<Record<PolicyKind, string>> = Object.freeze({
  candidate: "Privacy notice and candidate terms",
  employer: "Employer terms",
});

/** Who accepts each policy. */
export const POLICY_AUDIENCE: Readonly<Record<PolicyKind, string>> = Object.freeze({
  candidate: "Candidates",
  employer: "Employer users",
});

/** A version number: one to three parts of up to four digits, such as `1`, `1.1` or `2.0.3`. */
export const POLICY_VERSION_PATTERN = /^\d{1,4}(\.\d{1,4}){0,2}$/;
export const POLICY_SUMMARY_MIN = 10;
export const POLICY_SUMMARY_MAX = 400;

export type PolicyDraft = { kind: string; version: string; summary: string; effective: string };

export type PolicyProblem =
  | "invalid_kind"
  | "invalid_version"
  | "version_not_after_current"
  | "summary_too_short"
  | "summary_too_long"
  | "invalid_effective_date";

/** Compares two version numbers part by part (`1.10` is after `1.9`; `1` equals `1.0`). Negative, zero or positive. */
export function compareVersions(_a: string, _b: string): number {
  return 0; // RC1 contract stub
}

/** The summary as stored and shown: visible text with inner whitespace collapsed. */
export function policySummary(_summary: string): string {
  return ""; // RC1 contract stub
}

/**
 * What is wrong with a version the operator is about to publish, or `null`: a known policy, a version number after the
 * current one, a summary of 10 to 400 characters, and a real calendar date (YYYY-MM-DD) for the effective date.
 */
export function policyDraftProblem(_draft: PolicyDraft, _currentVersion: string | null): PolicyProblem | null {
  return "invalid_kind"; // RC1 contract stub
}

/** The policy an account accepts: candidates the candidate policy, employer accounts the employer terms; operators none. */
export function policyKindFor(_role: "candidate" | "recruiter" | "operator" | null): PolicyKind | null {
  return null; // RC1 contract stub
}
