import { DEFAULT_SECURITY_POLICY, policyGaps, sessionExpired, type PolicyGap, type SecurityPolicy } from "@truthboard/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * (AC1) The security state authorize reads on every request: a company's policy, a member's gaps against it, and the
 * age of an employer session. A leaf module (core and generated types only), so authorize, the workspace gate and the
 * account and settings readers share it without a cycle.
 */

/** Memberships read for one user; the same cap as authorize's (MEMBERSHIP_SCAN). */
const MEMBERSHIP_SCAN = 100;

export async function companyPolicy(ctx: QueryCtx, companyId: Id<"companies">): Promise<SecurityPolicy> {
  const row = await ctx.db.query("securityPolicies").withIndex("by_company", (q) => q.eq("companyId", companyId)).unique();
  return row ? { requireTwoStep: row.requireTwoStep, sessionHours: row.sessionHours, domainOnly: row.domainOnly } : { ...DEFAULT_SECURITY_POLICY };
}

export async function twoStepOn(ctx: QueryCtx, userId: Id<"users">): Promise<boolean> {
  const row = await ctx.db.query("signInMethods").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  return row?.twoStep === true;
}

/**
 * Why a member doesn't meet the policy, read fresh: their role and two-step status, and for domain-only the email
 * this session signed in with (`signInEmail`: the provider-verified email, read only when the policy needs it). Domain
 * sign-in is a restriction on the session, so the email on record never stands in for it; no verified email fails
 * closed.
 */
export async function memberGaps(
  ctx: QueryCtx,
  membership: Doc<"memberships">,
  company: Doc<"companies">,
  signInEmail: () => Promise<string | null>,
  policy?: SecurityPolicy,
): Promise<PolicyGap[]> {
  const rules = policy ?? (await companyPolicy(ctx, company._id));
  if (!rules.requireTwoStep && !rules.domainOnly) return [];
  const twoStep = rules.requireTwoStep ? await twoStepOn(ctx, membership.userId) : false;
  const email = rules.domainOnly ? await signInEmail() : null;
  return policyGaps(rules, { role: membership.role, twoStep, email }, company.domain ?? null);
}

/** The person's one active membership, or null. */
export async function activeMembershipOf(ctx: QueryCtx, userId: Id<"users">): Promise<Doc<"memberships"> | null> {
  const rows = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", userId)).take(MEMBERSHIP_SCAN);
  return rows.find((m) => m.status === "active") ?? null;
}

/**
 * Whether an employer session has outlived its company's session length (7 days with no company). Fails closed: a
 * session with no recorded start has ended.
 */
export async function employerSessionExpired(ctx: QueryCtx, userId: Id<"users">, startedAt: number | undefined): Promise<boolean> {
  if (startedAt === undefined) return true;
  const membership = await activeMembershipOf(ctx, userId);
  const policy = membership ? await companyPolicy(ctx, membership.companyId) : DEFAULT_SECURITY_POLICY;
  return sessionExpired(startedAt, policy.sessionHours, Date.now());
}
