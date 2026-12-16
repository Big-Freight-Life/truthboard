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

const notYet = (): never => {
  throw new Error("not implemented");
};

export function isSessionHours(_value: unknown): _value is SessionHours {
  return notYet();
}
export function sessionExpired(_startedAt: number, _hours: number, _now: number): boolean {
  return notYet();
}
export function canRevealRole(_role: string): boolean {
  return notYet();
}
export function policyGaps(_policy: SecurityPolicy, _member: PolicyMember, _domain: string | null): PolicyGap[] {
  return notYet();
}
export function securityPolicyProblem(_policy: SecurityPolicy, _company: { domainVerified: boolean }): "invalid_request" | "session_length_invalid" | "domain_unverified" | null {
  return notYet();
}
export function closureEffectiveAt(_scheduledAt: number): number {
  return notYet();
}
export function exportFresh(_exportedAt: number | null, _now: number): boolean {
  return notYet();
}
export function closureNameMatches(_typed: string, _name: string): boolean {
  return notYet();
}
export function cleanAccountName(_raw: string): string {
  return notYet();
}
export function accountNameProblem(_raw: string): "name_required" | "name_too_long" | "name_characters" | null {
  return notYet();
}
export function deviceLabel(_userAgent: string | undefined | null): string {
  return notYet();
}
export function cleanDeviceLabel(_label: unknown): string {
  return notYet();
}
