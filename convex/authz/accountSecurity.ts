import { DEFAULT_SECURITY_POLICY, PASSKEYS_MAX, accountNameProblem, canRevealRole, cleanAccountName, cleanPasskeyName, policyGaps, sessionExpired } from "@truthboard/core";
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { resolveSession } from "../identity/resolveSession";
import { endSignInSession } from "./signInSessions";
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
 * and fix it here, or read their two-step status. Domain-only sign-in checks the email each session signed in with,
 * so a person blocked by it signs in again with their email at the domain; "Use the email I signed in with" keeps the
 * work email on record in step with it. Turning two-step on is the
 * provider's own flow (F1). Every change is one entry in the person's security log, one in their company's audit log
 * (area `account`) when they belong to one, and one in the hash-chained auditLog. A save that changes nothing writes
 * nothing.
 */
export type AccountHome = {
  name: string | null;
  email: string | null;
  /** The provider-verified email this session signed in with: what the domain policy checks. */
  signInEmail: string | null;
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

/** Live sessions listed, newest first; a person has a handful. */
export const SESSIONS_SHOWN = 50;
/** Sessions Sign out other sessions ends per read, and per transaction before it continues in another. */
export const SIGN_OUT_PAGE = 100;
export const SIGN_OUT_PER_TRANSACTION = 400;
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

/** The person's sessions not yet ended, newest first (through `by_user_live`, so ended rows are never read). */
const openSessions = (ctx: QueryCtx, userId: Id<"users">) =>
  ctx.db.query("signInSessions").withIndex("by_user_live", (q) => q.eq("userId", userId).eq("endedAt", undefined)).order("desc");

/** The person's live sessions: not ended, and inside their company's session length. Newest first. */
async function liveSessions(ctx: QueryCtx, userId: Id<"users">, sessionHours: number): Promise<Doc<"signInSessions">[]> {
  const rows = await openSessions(ctx, userId).take(SESSIONS_SHOWN);
  const now = Date.now();
  // Open rows only (the index), so what's left to drop is a session past the company's session length.
  return rows.filter((row) => !sessionExpired(row.startedAt, sessionHours, now));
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
  const signInEmail = await verifiedEmail(ctx);
  return {
    name: profile?.name ?? null,
    email: membership?.email ?? null,
    companyName: company?.name ?? null,
    teamRole: role,
    domain: company?.domain ?? null,
    domainManaged: company?.domainVerified === true,
    methods: await methodsOf(ctx, userId),
    twoStepRequired: policy.requireTwoStep && role !== null && canRevealRole(role),
    signInEmail,
    gaps: membership && company ? await memberGaps(ctx, membership, company, async () => signInEmail, policy) : [],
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
async function endAndRevoke(ctx: MutationCtx, row: Doc<"signInSessions">, reason: "signed_out_elsewhere" | "signed_out_others", subject: string): Promise<boolean> {
  if (!(await endSignInSession(ctx, row, reason))) return false;
  await ctx.scheduler.runAfter(0, internal.identity.session.revokeAtProvider, { provider: row.provider, subject, sessionId: row.sessionId });
  return true;
}

/** The provider's subject for the signed-in person, from the verified token. */
async function subjectOf(ctx: QueryCtx): Promise<string> {
  const identity = await ctx.auth.getUserIdentity();
  return identity?.subject ?? fail("forbidden");
}

/** Signs out one of the person's other sessions. This session signs out from the menu (`use_sign_out`). */
export async function signOutSession(ctx: MutationCtx, sessionId: Id<"signInSessions">): Promise<void> {
  const { userId, company } = await me(ctx);
  const row = await ctx.db.get(sessionId);
  if (!row || row.userId !== userId || row.endedAt !== undefined) return fail("session_not_found");
  if (row._id === (await currentSessionId(ctx))) return fail("use_sign_out");
  await endAndRevoke(ctx, row, "signed_out_elsewhere", await subjectOf(ctx));
  await recordSecurityChange(ctx, { userId, kind: "session_signed_out", detail: row.device, companyId: company?._id ?? null, area: "account" });
}

/**
 * Signs out every other session the person has: each one not yet ended, however many (the expired ones too, so none
 * is left open). Their next requests are refused at once. Past `SIGN_OUT_PER_TRANSACTION` the rest continue in another
 * transaction (`endOtherSessions`). The count logged is the sessions that were still live.
 */
export async function signOutOtherSessions(ctx: MutationCtx): Promise<{ ended: number }> {
  const { userId, company } = await me(ctx);
  const current = await currentSessionId(ctx);
  const subject = await subjectOf(ctx);
  const sessionHours = company ? (await companyPolicy(ctx, company._id)).sessionHours : DEFAULT_SECURITY_POLICY.sessionHours;
  const { live } = await endOtherSessions(ctx, { userId, keep: current, subject, sessionHours });
  if (live > 0) await recordSecurityChange(ctx, { userId, kind: "other_sessions_signed_out", detail: String(live), companyId: company?._id ?? null, area: "account" });
  return { ended: live };
}

/**
 * Ends up to `SIGN_OUT_PER_TRANSACTION` of the person's sessions not yet ended, all but `keep`, and schedules itself
 * for any left. Each read is of open rows only, and each row it ends leaves that range, so it always moves on.
 */
export async function endOtherSessions(
  ctx: MutationCtx,
  args: { userId: Id<"users">; keep: string | null; subject: string; sessionHours: number },
): Promise<{ ended: number; live: number }> {
  const now = Date.now();
  let ended = 0;
  let live = 0;
  // A fixed number of pages, so a transaction's reads and scheduled revocations stay bounded whatever happens.
  for (let page = 0; page < SIGN_OUT_PER_TRANSACTION / SIGN_OUT_PAGE; page += 1) {
    const others = (await openSessions(ctx, args.userId).take(SIGN_OUT_PAGE + 1)).filter((row) => row._id !== args.keep).slice(0, SIGN_OUT_PAGE);
    if (others.length === 0) return { ended, live };
    for (const row of others) {
      if (!sessionExpired(row.startedAt, args.sessionHours, now)) live += 1;
      if (await endAndRevoke(ctx, row, "signed_out_others", args.subject)) ended += 1;
    }
  }
  await ctx.scheduler.runAfter(0, internal.employer.account.endOtherSessionsLater, args);
  return { ended, live };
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

/** What a provider reports, as Truthboard keeps it: passkey names cleaned and capped, at most `PASSKEYS_MAX`. */
function fromProvider(methods: SignInMethodsView): SignInMethodsView {
  return {
    twoStep: methods.twoStep,
    google: methods.google,
    passkeys: methods.passkeys.slice(0, PASSKEYS_MAX).map((p) => ({ id: p.id, name: cleanPasskeyName(p.name), addedAt: p.addedAt })),
  };
}

/**
 * After the provider made the change: keeps Truthboard's record of the person's methods (what the policy reads) from
 * what the provider now reports, or, when it reports nothing for them, from the change itself.
 *
 * Checked again here, in the transaction that writes: two-step can't go from on to off for someone the company
 * requires it of (`two_step_required`), whatever changed since `checkFactorChange`. That is also the last-Admin rule
 * for two-step: an Admin who meets a two-step policy can't stop meeting it, so the company never loses its last Admin
 * who can act this way. Refused here, the provider has already made its change while Truthboard keeps two-step on:
 * TODO(F1): the real adapter asks the provider only after this check passes, restores two-step when the record is
 * refused, and the provider's webhooks (which also refresh this record when a person changes a method in the
 * provider's own screens) apply the same rule, or hand the account to the operator's recovery path. This is an F1
 * acceptance item in docs/codex-build-plan.md (F1 row) and convex/identity/README.md.
 */
export async function recordFactorChange(ctx: MutationCtx, change: FactorChange, after: SignInMethodsView | null): Promise<void> {
  const { userId, membership, company } = await me(ctx);
  const before = await methodsOf(ctx, userId);
  const next = after ? fromProvider(after) : applyLocally(before, change);
  if (SAME(before, next)) return;
  if (before.twoStep && !next.twoStep && membership && company) {
    const policy = await companyPolicy(ctx, company._id);
    if (policy.requireTwoStep && canRevealRole(membership.role)) fail("two_step_required");
  }
  const row = await methodsRow(ctx, userId);
  const fields = { twoStep: next.twoStep, google: next.google, passkeys: next.passkeys, updatedAt: Date.now() };
  if (row) await ctx.db.patch(row._id, fields);
  else await ctx.db.insert("signInMethods", { userId, ...fields });
  const detail = change.kind === "removePasskey" ? before.passkeys.find((p) => p.id === change.passkeyId)?.name : undefined;
  await recordSecurityChange(ctx, { userId, kind: KIND[change.kind], detail, companyId: company?._id ?? null, area: "account" });
}
