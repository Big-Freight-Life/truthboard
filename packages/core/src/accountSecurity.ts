/**
 * (AC1) Account and company security rules: session length, the security policy, company closure, and the account
 * name and device label people see. Product rules only: where they are enforced is convex/authz.
 */
export const SESSION_HOURS = Object.freeze([8, 24, 168, 720] as const);
export type SessionHours = (typeof SESSION_HOURS)[number];
export const DEFAULT_SESSION_HOURS: SessionHours = 168;

export type SecurityPolicy = { requireTwoStep: boolean; sessionHours: number; domainOnly: boolean };
export const DEFAULT_SECURITY_POLICY: Readonly<SecurityPolicy> = Object.freeze({ requireTwoStep: false, sessionHours: DEFAULT_SESSION_HOURS, domainOnly: false });

export type PolicyGap = "two_step_off" | "email_off_domain";
export type PolicyMember = { role: string; twoStep: boolean; email: string | null };

export const CLOSURE_GRACE_DAYS = 14;
export const EXPORT_FRESH_DAYS = 30;
export const ACCOUNT_NAME_MAX = 80;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A start this far ahead of the server's clock is tolerated (clock skew); further ahead is not trusted. */
const CLOCK_SKEW_MS = 5 * 60_000;

export function isSessionHours(value: unknown): value is SessionHours {
  return typeof value === "number" && (SESSION_HOURS as readonly number[]).includes(value);
}

/** Whether a session that started at `startedAt` has outlived `hours`. Fails closed on anything it can't trust. */
export function sessionExpired(startedAt: number, hours: number, now: number): boolean {
  if (!Number.isFinite(startedAt) || startedAt < 0 || !isSessionHours(hours)) return true;
  if (startedAt > now + CLOCK_SKEW_MS) return true;
  return now - startedAt > hours * HOUR_MS;
}

/** Admins and Recruiters can reveal (spec 6b); hiring managers can't. */
export function canRevealRole(role: string): boolean {
  return role === "admin" || role === "recruiter";
}

/** What keeps a member from meeting the policy. Domain-only with no verified domain to compare against fails closed. */
export function policyGaps(policy: SecurityPolicy, member: PolicyMember, domain: string | null): PolicyGap[] {
  const gaps: PolicyGap[] = [];
  if (policy.requireTwoStep && canRevealRole(member.role) && !member.twoStep) gaps.push("two_step_off");
  if (policy.domainOnly && !emailAtDomain(member.email, domain)) gaps.push("email_off_domain");
  return gaps;
}

function emailAtDomain(email: string | null, domain: string | null): boolean {
  if (!email || !domain) return false;
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf("@");
  return at > 0 && normalized.slice(at + 1) === domain.trim().toLowerCase();
}

export function securityPolicyProblem(policy: SecurityPolicy, company: { domainVerified: boolean }): "invalid_request" | "session_length_invalid" | "domain_unverified" | null {
  if (typeof policy.requireTwoStep !== "boolean" || typeof policy.domainOnly !== "boolean") return "invalid_request";
  if (!isSessionHours(policy.sessionHours)) return "session_length_invalid";
  if (policy.domainOnly && !company.domainVerified) return "domain_unverified";
  return null;
}

export function closureEffectiveAt(scheduledAt: number): number {
  return scheduledAt + CLOSURE_GRACE_DAYS * DAY_MS;
}

/** An export from the last 30 days; never one from the future. */
export function exportFresh(exportedAt: number | null, now: number): boolean {
  if (exportedAt === null || exportedAt > now) return false;
  return now - exportedAt <= EXPORT_FRESH_DAYS * DAY_MS;
}

const nameKey = (value: string) => value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

/** The confirmation typed to close: the company's name, ignoring case, spacing and width. Never an empty match. */
export function closureNameMatches(typed: string, name: string): boolean {
  const key = nameKey(name);
  return key.length > 0 && nameKey(typed) === key;
}

/** Hidden, control, format and direction characters, line separators and blank fillers: never in a name. */
const NAME_HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029\u115F\u1160\u3164\uFFA0\u2800]/u;

export function cleanAccountName(raw: string): string {
  return raw.normalize("NFKC").trim().replace(/ {2,}/g, " ");
}

/** Longest passkey name kept, and most passkeys kept, from what a provider reports. */
export const PASSKEY_NAME_MAX = 80;
export const PASSKEYS_MAX = 50;
const HIDDEN_ALL = new RegExp(NAME_HIDDEN.source, "gu");

/**
 * A provider-supplied passkey name as Truthboard keeps and shows it: hidden and control characters removed, spaces
 * collapsed, at most `PASSKEY_NAME_MAX` characters, "Passkey" when nothing is left.
 */
export function cleanPasskeyName(raw: unknown): string {
  const text = typeof raw === "string" ? raw.normalize("NFKC").replace(HIDDEN_ALL, "").replace(/\s+/g, " ").trim() : "";
  const name = Array.from(text).slice(0, PASSKEY_NAME_MAX).join("").trim();
  return name.length > 0 ? name : "Passkey";
}

export function accountNameProblem(raw: string): "name_required" | "name_too_long" | "name_characters" | null {
  const name = cleanAccountName(raw);
  if (NAME_HIDDEN.test(name)) return "name_characters";
  if (name.length === 0) return "name_required";
  if (Array.from(name).length > ACCOUNT_NAME_MAX) return "name_too_long";
  return null;
}

const BROWSERS = ["Edge", "Opera", "Firefox", "Chrome", "Safari"] as const;
const SYSTEMS = ["Windows", "macOS", "iPhone", "iPad", "Android", "ChromeOS", "Linux"] as const;
const UNKNOWN_DEVICE = "A browser";
const DEVICE_LABELS = new Set<string>([UNKNOWN_DEVICE, ...BROWSERS.flatMap((b) => SYSTEMS.map((s) => `${b} on ${s}`))]);

/** "Chrome on macOS" from a user agent, or "A browser". Display only: the server keeps only a label from this list. */
export function deviceLabel(userAgent: string | undefined | null): string {
  const ua = typeof userAgent === "string" ? userAgent.slice(0, 512) : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "ChromeOS" : /Macintosh|Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  return browser && system ? `${browser} on ${system}` : UNKNOWN_DEVICE;
}

export function cleanDeviceLabel(label: unknown): string {
  return typeof label === "string" && DEVICE_LABELS.has(label) ? label : UNKNOWN_DEVICE;
}
