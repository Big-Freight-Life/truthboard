import { DEFAULT_SECURITY_POLICY, accountNameProblem, canRevealRole, cleanAccountName, policyGaps, sessionExpired } from "@truthboard/core";
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { resolveSession } from "../identity/resolveSession";
import { endSignInSession } from "../identity/sessionLedger";
import { verifiedEmail } from "../identity/verifiedEmail";
import type { PolicyGap, SignInMethodsView } from "./accountSecurityTypes";
import { appendCompanyAudit, type CompanyAuditChange } from "./companyAudit";
import { requireActor, requireCapability } from "./guards";
import { authorize } from "./index";
import { appendAudit } from "./logs";
import { activeMembershipOf, companyPolicy, memberGaps } from "./securityState";

export type { PolicyGap, SignInMethodsView };

/**
 * AC1: Your account (prototype accounts.js), for an employer member (Admin, Recruiter or Hiring manager) and for an
 * employer account with no company yet. Every reader and writer authorizes `self.account` itself and acts only on the
 * signed-in person's own rows; the person comes from the verified session, never from input.
 *
 * `self.account` stays open to someone the company's security policy blocks (`policy_not_met`), so they can see why
 * and fix it here: use the email they signed in with, or read their two-step status. Turning two-step on is the
 * provider's own flow (F1). Every change is one entry in the person's security log, one in their company's audit log
 * (area `account`) when they belong to one, and one in the hash-chained auditLog. A save that changes nothing writes
 * nothing.
 */
export type AccountHome = {
  name: string | null;
  email: string | null;
  companyName: string | null;
  teamRole: "admin" | "recruiter" | "hiring_manager" | null;
  domain: string | null;
  /** The company's domain is verified, so the domain policy can apply. */
  domainManaged: boolean;
  methods: SignInMethodsView;
  /** The company requires two-step of this person (an Admin or Recruiter, with the policy on). */
  twoStepRequired: boolean;
  gaps: PolicyGap[];
  sessionHours: number;
  domainOnly: boolean;
  sessions: { id: Id<"signInSessions">; device: string; startedAt: number; current: boolean }[];
  log: { at: number; kind: Doc<"securityLog">["kind"]; detail: string | null }[];
};

export type FactorChange = { kind: "removePasskey"; passkeyId: string } | { kind: "disconnectGoogle" } | { kind: "turnOffTwoStep" };
type SecurityKind = Doc<"securityLog">["kind"];

/** Sessions listed and signed out at once; a person has a handful. */
export const SESSIONS_SHOWN = 50;
/** Security log entries shown, newest first. */
export const SECURITY_LOG_SHOWN = 50;

const fail = (code: string): never => {
  throw new ConvexError(code);
};

const NO_METHODS: SignInMethodsView = { twoStep: false, google: false, passkeys: [] };

/** The signed-in employer account (role recruiter), or `forbidden`. Its company membership, if any, with the company. */
async function me(ctx: QueryCtx): Promise<{ userId: Id<"users">; membership: Doc<"memberships"> | null; company: Doc<"companies"> | null }> {
  const result = await authorize(ctx, { op: "self.account" });
  if (!result.allowed) return fail("forbidden");
  const capability = requireCapability(result.capability, "self.account", {});
  const actor = requireActor(capability);
  if (actor.role !== "recruiter") return fail("forbidden");
  const membership = await activeMembershipOf(ctx, actor.userId);
  const company = membership ? await ctx.db.get(membership.companyId) : null;
  return { userId: actor.userId, membership: membership && company ? membership : null, company };
}

/** Truthboard's record of this request's sign-in session (resolveSession has already checked it is live and the person's). */
async function currentSessionId(ctx: QueryCtx): Promise<string | null> {
  const session = await resolveSession(ctx);
  return session.state === "ready" ? (session.signInSessionId ?? null) : null;
}

const methodsRow = (ctx: QueryCtx, userId: Id<"users">) => ctx.db.query("signInMethods").withIndex("by_user", (q) => q.eq("userId", userId)).unique();

async function methodsOf(ctx: QueryCtx, userId: Id<"users">): Promise<SignInMethodsView> {
  const row = await methodsRow(ctx, userId);
  return row ? { twoStep: row.twoStep, google: row.google, passkeys: row.passkeys.map((p) => ({ id: p.id, name: p.name, addedAt: p.addedAt })) } : { ...NO_METHODS, passkeys: [] };
}

/** The person's live sessions: not ended, and inside their company's session length. Newest first. */
async function liveSessions(ctx: QueryCtx, userId: Id<"users">, sessionHours: number): Promise<Doc<"signInSessions">[]> {
  const rows = await ctx.db.query("signInSessions").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").take(SESSIONS_SHOWN);
  const now = Date.now();
  return rows.filter((row) => row.endedAt === undefined && !sessionExpired(row.startedAt, sessionHours, now));
}

/**
 * One security change: the person's own log, their company's audit log (when they belong to one, under `area`), and
 * the hash-chained auditLog. The company audit entry is left out when `companyEntry` is false: the policy, export and
 * closure writers add their own (areas `security` and `data`).
 */
export async function recordSecurityChange(
  ctx: MutationCtx,
  change: {
    userId: Id<"users">;
    kind: SecurityKind;
    detail?: string;
    companyId: Id<"companies"> | null;
    area: "account" | "security" | "data";
    changes?: CompanyAuditChange[];
  },
): Promise<void> {
  await ctx.db.insert("securityLog", { userId: change.userId, at: Date.now(), kind: change.kind, ...(change.detail ? { detail: change.detail } : {}) });
  if (change.companyId) {
    await appendCompanyAudit(ctx, { companyId: change.companyId, actorId: change.userId, area: change.area, action: `${change.area}.${change.kind}`, changes: change.changes });
  }
  await appendAudit(ctx, {
    actorId: change.userId,
    action: `${change.area}.${change.kind}`,
    targetKind: change.companyId ? "company" : "user",
    targetId: change.companyId ?? change.userId,
  });
}

export async function readAccountHome(ctx: QueryCtx): Promise<AccountHome> {
  const { userId, membership, company } = await me(ctx);
  const policy = company ? await companyPolicy(ctx, company._id) : { ...DEFAULT_SECURITY_POLICY };
  const current = await currentSessionId(ctx);
  const profile = await ctx.db.query("accountProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  const log = await ctx.db.query("securityLog").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").take(SECURITY_LOG_SHOWN);
  const role = membership && membership.role !== "viewer" ? membership.role : null;
  return {
    name: profile?.name ?? null,
    email: membership?.email ?? null,
    companyName: company?.name ?? null,
    teamRole: role,
    domain: company?.domain ?? null,
    domainManaged: company?.domainVerified === true,
    methods: await methodsOf(ctx, userId),
    twoStepRequired: policy.requireTwoStep && role !== null && canRevealRole(role),
    gaps: membership && company ? await memberGaps(ctx, membership, company, policy) : [],
    sessionHours: policy.sessionHours,
    domainOnly: policy.domainOnly,
    sessions: (await liveSessions(ctx, userId, policy.sessionHours)).map((row) => ({ id: row._id, device: row.device, startedAt: row.startedAt, current: row._id === current })),
    log: log.map((entry) => ({ at: entry.at, kind: entry.kind, detail: entry.detail ?? null })),
  };
}

export async function saveAccountName(ctx: MutationCtx, raw: string): Promise<void> {
  const { userId, company } = await me(ctx);
  const problem = accountNameProblem(raw);
  if (problem) fail(problem);
  const name = cleanAccountName(raw);
  const row = await ctx.db.query("accountProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  if (row?.name === name) return;
  if (row) await ctx.db.patch(row._id, { name, updatedAt: Date.now() });
  else await ctx.db.insert("accountProfiles", { userId, name, updatedAt: Date.now() });
  await recordSecurityChange(ctx, { userId, kind: "name_changed", companyId: company?._id ?? null, area: "account", changes: [{ field: "name", from: row?.name ?? "", to: name }] });
}

/** Ends the session in Truthboard's record (which refuses its next request at once), then at the provider. */
async function endAndRevoke(ctx: MutationCtx, row: Doc<"signInSessions">, reason: "signed_out_elsewhere" | "signed_out_others"): Promise<boolean> {
  if (!(await endSignInSession(ctx, row, reason))) return false;
  const identity = await ctx.auth.getUserIdentity();
  if (identity) await ctx.scheduler.runAfter(0, internal.identity.session.revokeAtProvider, { provider: row.provider, subject: identity.subject, sessionId: row.sessionId });
  return true;
}

/** Signs out one of the person's other sessions. This session signs out from the menu (`use_sign_out`). */
export async function signOutSession(ctx: MutationCtx, sessionId: Id<"signInSessions">): Promise<void> {
  const { userId, company } = await me(ctx);
  const row = await ctx.db.get(sessionId);
  if (!row || row.userId !== userId || row.endedAt !== undefined) return fail("session_not_found");
  if (row._id === (await currentSessionId(ctx))) return fail("use_sign_out");
  await endAndRevoke(ctx, row, "signed_out_elsewhere");
  await recordSecurityChange(ctx, { userId, kind: "session_signed_out", detail: row.device, companyId: company?._id ?? null, area: "account" });
}

export async function signOutOtherSessions(ctx: MutationCtx): Promise<{ ended: number }> {
  const { userId, company } = await me(ctx);
  const current = await currentSessionId(ctx);
  const rows = await ctx.db.query("signInSessions").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").take(SESSIONS_SHOWN);
  let ended = 0;
  for (const row of rows) {
    if (row.endedAt !== undefined || row._id === current) continue;
    if (await endAndRevoke(ctx, row, "signed_out_others")) ended += 1;
  }
  if (ended > 0) await recordSecurityChange(ctx, { userId, kind: "other_sessions_signed_out", detail: String(ended), companyId: company?._id ?? null, area: "account" });
  return { ended };
}

/** Active Admins of the company who would meet `policy` (one membership's email swapped for `swap`, if given). */
async function adminsMeeting(ctx: QueryCtx, company: Doc<"companies">, swap: { membershipId: Id<"memberships">; email: string } | null): Promise<number> {
  const policy = await companyPolicy(ctx, company._id);
  const members = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", company._id)).take(500);
  let count = 0;
  for (const m of members) {
    if (m.status !== "active" || m.role !== "admin") continue;
    const email = swap && swap.membershipId === m._id ? swap.email : (m.email ?? null);
    const twoStep = policy.requireTwoStep ? (await methodsOf(ctx, m.userId)).twoStep : false;
    if (policyGaps(policy, { role: m.role, twoStep, email }, company.domain ?? null).length === 0) count += 1;
  }
  return count;
}

/**
 * Makes the person's work email the provider-verified email this session signed in with. Open while the domain policy
 * blocks them, so they can fix it; refused (`last_admin`) when it would leave the company with no active Admin who
 * meets its policy.
 */
export async function useSignInEmail(ctx: MutationCtx): Promise<void> {
  const { userId, membership, company } = await me(ctx);
  if (!membership || !company) return fail("forbidden");
  const raw = await verifiedEmail(ctx);
  if (!raw) return fail("email_not_verified");
  const email = raw.trim().toLowerCase();
  if (email === (membership.email ?? null)) return;
  if (membership.role === "admin") {
    const before = await adminsMeeting(ctx, company, null);
    const after = await adminsMeeting(ctx, company, { membershipId: membership._id, email });
    if (before > 0 && after === 0) fail("last_admin");
  }
  await ctx.db.patch(membership._id, { email });
  await recordSecurityChange(ctx, { userId, kind: "email_updated", companyId: company._id, area: "account", changes: [{ field: "email", from: membership.email ?? "", to: email }] });
}

/** Whether the change is allowed: the passkey is theirs, and two-step isn't required of them. Before the provider is asked. */
export async function checkFactorChange(ctx: MutationCtx, change: FactorChange): Promise<void> {
  const { userId, membership, company } = await me(ctx);
  const methods = await methodsOf(ctx, userId);
  if (change.kind === "removePasskey" && !methods.passkeys.some((p) => p.id === change.passkeyId)) fail("passkey_not_found");
  if (change.kind === "turnOffTwoStep" && membership && company) {
    const policy = await companyPolicy(ctx, company._id);
    if (policy.requireTwoStep && canRevealRole(membership.role)) fail("two_step_required");
  }
}

function applyLocally(methods: SignInMethodsView, change: FactorChange): SignInMethodsView {
  if (change.kind === "removePasskey") return { ...methods, passkeys: methods.passkeys.filter((p) => p.id !== change.passkeyId) };
  if (change.kind === "disconnectGoogle") return { ...methods, google: false };
  return { ...methods, twoStep: false };
}

const SAME = (a: SignInMethodsView, b: SignInMethodsView) => JSON.stringify(a) === JSON.stringify(b);
const KIND: Record<FactorChange["kind"], SecurityKind> = { removePasskey: "passkey_removed", disconnectGoogle: "google_disconnected", turnOffTwoStep: "two_step_off" };

/**
 * After the provider made the change: keeps Truthboard's record of the person's methods (what the policy reads) from
 * what the provider now reports, or, when it reports nothing for them, from the change itself. TODO(F1): the provider's
 * webhooks also refresh this record when a person changes a method in the provider's own screens.
 */
export async function recordFactorChange(ctx: MutationCtx, change: FactorChange, after: SignInMethodsView | null): Promise<void> {
  const { userId, company } = await me(ctx);
  const before = await methodsOf(ctx, userId);
  const next = after ?? applyLocally(before, change);
  if (SAME(before, next)) return;
  const row = await methodsRow(ctx, userId);
  const fields = { twoStep: next.twoStep, google: next.google, passkeys: next.passkeys, updatedAt: Date.now() };
  if (row) await ctx.db.patch(row._id, fields);
  else await ctx.db.insert("signInMethods", { userId, ...fields });
  const detail = change.kind === "removePasskey" ? before.passkeys.find((p) => p.id === change.passkeyId)?.name : undefined;
  await recordSecurityChange(ctx, { userId, kind: KIND[change.kind], detail, companyId: company?._id ?? null, area: "account" });
}
