/**
 * Company setup, domain verification and team invitations (spec 6 step 2, 6b; build plan J1). Pure rules: the
 * authorization layer applies them on the server, and the web app shows their reasons.
 */
import { visibleText } from "./consent";

/** The prototype's industry list (company.js). */
export const COMPANY_INDUSTRIES = Object.freeze([
  "Agriculture", "Construction", "Education", "Energy", "Finance and insurance", "Government", "Healthcare", "Hospitality", "Manufacturing",
  "Media and entertainment", "Nonprofit", "Professional services", "Retail and ecommerce", "Technology", "Transportation and logistics", "Other",
] as const);
/** The prototype's company size bands (company.js). */
export const COMPANY_SIZES = Object.freeze(["1–10", "11–50", "51–200", "201–500", "501–1,000", "1,001–5,000", "5,001+"] as const);

/** Headquarters state or territory, as the prototype lists them (data.js `US_STATES`): code and name. */
export const HQ_STATES = Object.freeze([
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"],
  ["DE", "Delaware"], ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"],
  ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"],
  ["MN", "Minnesota"], ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"],
  ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"],
  ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"],
  ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
  ["DC", "District of Columbia"], ["AS", "American Samoa"], ["GU", "Guam"], ["MP", "Northern Mariana Islands"], ["PR", "Puerto Rico"], ["VI", "U.S. Virgin Islands"],
] as const);
const HQ_STATE_CODES: ReadonlySet<string> = new Set(HQ_STATES.map(([code]) => code));

export const MAX_COMPANY_FIELD = 80;
export const MAX_DOMAIN_LENGTH = 253;
export const MAX_WEBSITE_LENGTH = 300;

/**
 * Free email providers: a person whose work email is at one of these cannot create or join a company, and no company
 * can use one as its domain (handoff 4). Not exhaustive; a provider missed here still needs operator approval.
 */
export const FREE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "rocketmail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "mail.com",
  "zoho.com", "yandex.com", "yandex.ru", "fastmail.com", "hey.com", "tutanota.com", "tuta.io", "qq.com", "163.com", "126.com",
  "att.net", "comcast.net", "sbcglobal.net", "verizon.net", "yahoo.co.uk", "hotmail.co.uk", "outlook.co.uk", "web.de", "mail.ru",
]);

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** A bare domain (no scheme, path, port or IP), lower-cased and trimmed; null if it is not one. */
export function normalizeDomain(value: string): string | null {
  const domain = value.trim().toLowerCase();
  if (!domain || domain.length > MAX_DOMAIN_LENGTH) return null;
  const labels = domain.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label))) return null;
  // The last label is a name, never a number: no IPv4 literal.
  if (/^\d+$/.test(labels.at(-1)!)) return null;
  return domain;
}

export function isFreeEmailDomain(domain: string): boolean {
  return FREE_EMAIL_DOMAINS.has(domain.trim().toLowerCase());
}

/** The domain of a well-formed email (lower-cased), or null. */
export function emailDomain(email: string): string | null {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.indexOf("@");
  if (at <= 0 || at !== trimmed.lastIndexOf("@") || /\s/.test(trimmed)) return null;
  return normalizeDomain(trimmed.slice(at + 1));
}

/** Exact domain match only: a subdomain or a look-alike suffix never matches. */
export function emailMatchesDomain(email: string | null | undefined, domain: string): boolean {
  if (!email) return false;
  return emailDomain(email) === domain;
}

/** Empty, or an https URL (the prototype's rule). */
export function validWebsite(url: string): boolean {
  if (url === "") return true;
  return url.length <= MAX_WEBSITE_LENGTH && /^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s]*)?$/i.test(url);
}

export type CompanyProfileInput = { name: string; domain: string; website: string; industry: string; size: string; city: string; state: string };
export type CompanyProfileProblem = "name_required" | "name_too_long" | "invalid_domain" | "free_email_domain" | "invalid_website" | "invalid_details";

export function companyProfileProblem(input: CompanyProfileInput): CompanyProfileProblem | null {
  const name = visibleText(input.name);
  if (!name) return "name_required";
  if ([...name].length > MAX_COMPANY_FIELD) return "name_too_long";
  const domain = normalizeDomain(input.domain);
  if (!domain) return "invalid_domain";
  if (isFreeEmailDomain(domain)) return "free_email_domain";
  if (!validWebsite(input.website.trim())) return "invalid_website";
  const city = visibleText(input.city);
  const industries: readonly string[] = COMPANY_INDUSTRIES;
  const sizes: readonly string[] = COMPANY_SIZES;
  if (!industries.includes(input.industry) || !sizes.includes(input.size) || !HQ_STATE_CODES.has(input.state) || !city || [...city].length > MAX_COMPANY_FIELD) {
    return "invalid_details";
  }
  return null;
}

// ---- Domain verification (DNS TXT record or well-known file; the check runs through packages/egress) ----

export const VERIFY_TOKEN_PREFIX = "truthboard-verify=";
export const WELL_KNOWN_VERIFY_PATH = "/.well-known/truthboard-verify.txt";

/** Where the TXT record goes. */
export function verificationHost(domain: string): string {
  return `_truthboard.${domain}`;
}

/** A TXT answer verifies when one record (its chunks joined, outer spaces trimmed) is exactly the token. */
export function txtRecordsVerify(records: readonly (readonly string[])[], token: string): boolean {
  if (!token) return false;
  return records.some((chunks) => chunks.join("").trim() === token);
}

/** A well-known file verifies when its first line (trimmed) is exactly the token. */
export function wellKnownVerifies(body: string, token: string): boolean {
  if (!token) return false;
  return (body.split(/\r?\n/, 1)[0] ?? "").trim() === token;
}

// ---- Team invitations ----

/** Company roles an invitation may carry (spec 6b; the Reviewer role was dropped, 13a). */
export const INVITE_ROLES = Object.freeze(["admin", "recruiter", "hiring_manager"] as const);
export type InviteRole = (typeof INVITE_ROLES)[number];
export const MAX_PENDING_INVITES = 100;
export const MAX_REVIEW_REPLY = 2000;
/** An invitation lapses 14 days after it is sent; the Admin can send it again. */
export const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
/** The operator's optional message to a company about a decision (the internal reason is never shown to the company). */
export const MAX_COMPANY_MESSAGE = 2000;

/** A pending invitation still counts (listed, acceptable, against the cap) until its expiry time. */
export function invitationLive(invitation: { status: string; expiresAt: number }, now: number): boolean {
  return invitation.status === "pending" && now < invitation.expiresAt;
}

/** The message as the company will see it (visible text), null when there is none, or the reason it is refused. */
export function companyMessage(text: string | undefined): { message: string | null } | { problem: "message_too_long" } {
  const visible = visibleText(text ?? "");
  if ([...visible].length > MAX_COMPANY_MESSAGE) return { problem: "message_too_long" };
  return { message: visible || null };
}

export type InviteProblem = "invalid_email" | "email_wrong_domain" | "invalid_role" | "job_required";

/** Domain-bound (exact match with the company's verified domain), an invitable role, and a job for a hiring manager. */
export function inviteProblem(input: { email: string; role: string; jobIds: readonly string[]; companyDomain: string }): InviteProblem | null {
  if (!emailDomain(input.email)) return "invalid_email";
  if (!emailMatchesDomain(input.email, input.companyDomain)) return "email_wrong_domain";
  if (!(INVITE_ROLES as readonly string[]).includes(input.role)) return "invalid_role";
  if (input.role === "hiring_manager" && input.jobIds.length === 0) return "job_required";
  return null;
}

export function reviewReplyProblem(text: string): "reply_required" | "reply_too_long" | null {
  const visible = visibleText(text);
  if (!visible) return "reply_required";
  if ([...visible].length > MAX_REVIEW_REPLY) return "reply_too_long";
  return null;
}
