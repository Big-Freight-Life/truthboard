/**
 * Onboarding consent, publication rights and the candidate profile (spec 5 steps 1-3; build plan C4).
 *
 * The consent text is versioned. A candidate is visible to employers only while their accepted version is the
 * current one, every point is on, and they have attested publication rights. Self-access never depends on this.
 * This is Truthboard's own text, versioned here. The operator's privacy notice and terms are versioned separately
 * (policy.ts, RC1) and accepted separately: consent is separate from the terms (spec 5 step 2).
 */

/** The current consent text version. Changing the text means a new version; older acceptances stop counting. */
export const CONSENT_VERSION = "1.0";

/** The points of the consent text, each accepted separately and never pre-selected. */
export const CONSENT_POINTS = ["age", "score", "reveal", "human"] as const;
export type ConsentPoint = (typeof CONSENT_POINTS)[number];
export type ConsentPoints = Record<ConsentPoint, boolean>;

export type ConsentRecord = { version: string; acceptedAt: number; points: ConsentPoints };

/** True only for the current version with every point on. */
export function consentInForce(record: ConsentRecord | null | undefined, currentVersion: string = CONSENT_VERSION): boolean {
  if (!record || record.version !== currentVersion) return false;
  return CONSENT_POINTS.every((point) => record.points[point] === true);
}

/** Whether employers may see the candidate at all, as far as consent goes: consent in force and rights attested. */
export function readyForEmployers(state: { consent: ConsentRecord | null | undefined; rightsAttestedAt: number | null | undefined }): boolean {
  return consentInForce(state.consent) && typeof state.rightsAttestedAt === "number";
}

/**
 * Text as a reader sees it: NFKC-normalized, with default-ignorable code points (zero-width spaces, joiners and the
 * like) removed and outer whitespace trimmed. The same normalisation the judgment state checker applies.
 */
export function visibleText(value: string): string {
  return value.normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "").trim();
}

/**
 * The key a typed company name is matched on: visible text (NFKC, invisible characters removed, trimmed), inner
 * whitespace collapsed, case-insensitive. Empty when the name has no visible text.
 */
export function companyNameKey(name: string): string {
  return visibleText(name).replace(/\s+/gu, " ").toLowerCase();
}

export const MAX_COMPANY_NAME_LENGTH = 100;

/** Companies a candidate may block by typed name (refused with `name_block_limit`, whichever name is typed). */
export const MAX_NAME_BLOCKS = 200;

/** A typed company name to block: some visible text, at most the cap in code points. */
export function companyNameProblem(name: string): "invalid_company_name" | null {
  const key = companyNameKey(name);
  return key.length === 0 || Array.from(visibleText(name)).length > MAX_COMPANY_NAME_LENGTH ? "invalid_company_name" : null;
}

export const MAX_NAME_LENGTH = 100;
export const MAX_BIO_LENGTH = 280;
const LINKEDIN_PROFILE = /^https:\/\/(?:www\.)?linkedin\.com\/in\/[^\s/?#]+\/?$/;

export type ProfileInput = { name: string; linkedinUrl: string; bio: string };
export type ProfileProblem = "invalid_name" | "invalid_linkedin" | "invalid_bio";

const codePoints = (value: string) => Array.from(value).length;

/** The first problem with a profile, or null. Values are judged as trimmed. */
export function profileProblem(input: ProfileInput): ProfileProblem | null {
  const name = visibleText(input.name);
  if (name.length === 0 || codePoints(name) > MAX_NAME_LENGTH) return "invalid_name";
  if (!LINKEDIN_PROFILE.test(input.linkedinUrl.trim())) return "invalid_linkedin";
  if (codePoints(input.bio.trim()) > MAX_BIO_LENGTH) return "invalid_bio";
  return null;
}
