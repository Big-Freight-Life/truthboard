import {
  INVITE_TTL_MS,
  MAX_PENDING_INVITES,
  VERIFY_TOKEN_PREFIX,
  companyNameKey,
  companyProfileProblem,
  emailDomain,
  emailMatchesDomain,
  gettingStartedSteps,
  invitationLive,
  inviteProblem,
  isFreeEmailDomain,
  normalizeDomain,
  reviewReplyProblem,
  verificationHost,
  visibleText,
  type CompanyProfileInput,
  type GettingStartedStep,
  type InviteRole,
} from "@truthboard/core";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { internalMutation, type MutationCtx, type QueryCtx } from "../_generated/server";
import { verifiedEmail } from "../identity/verifiedEmail";
import { FORBIDDEN, type Capability, type InstanceMode } from "./contract";
import { appendCompanyAudit } from "./companyAudit";
import { requireActor, requireCapability } from "./guards";
import { authorize } from "./index";
import { requireCompanyAdmin } from "./employer";
import { approveSingleCompany, instanceMode, singleInstanceCompany, singleModeSetupClosed } from "./instance";
import { appendAudit } from "./logs";
import { activeMembership, gettingStartedDismissed } from "./workspace";

/**
 * J1: company setup, domain verification and the team (spec 6 step 2, 6b; build plan J1; prototype company.js).
 * Every writer takes a capability and checks it first (`requireCapability`, `requireActor`); the people and companies
 * it acts on come from that capability, never from the browser. Setup uses `employer.companySetup` (a recruiter who
 * belongs to no company); everything on an existing company uses `employer.companySettings` (its Admins).
 *
 * Work email: the identity provider's verified email (`verifiedEmail`), read for one request. A free-email person can
 * sign in but cannot create or join a company, and a company's domain must be the creator's own email domain.
 */
type Setup = Capability<"employer.companySetup">;
type Settings = Capability<"employer.companySettings">;

/** PROVISIONAL: the daily reveal quota a new company starts with once approved (spec 6.5: low, ramping). Ray to confirm. */
export const NEW_COMPANY_REVEAL_QUOTA = 5;
/** One domain check per company in this window, so a page cannot be used to hammer a domain's DNS or web server. */
export const DOMAIN_CHECK_INTERVAL_MS = 15_000;
/** Name blocks applied per scheduled step after a rename (each step reads the company's active grants once). */
export const NAME_BLOCK_PAGE = 100;
/** A company the operator approved (or later suspended) keeps its name: a rename goes through support or the operator. */
const NAME_LOCKED_STATUSES: ReadonlySet<string> = new Set(["approved", "suspended"]);

const setupActor = (capability: Setup) => requireActor(requireCapability(capability, "employer.companySetup", {}));
function settingsCompany(capability: Settings): { actorId: Id<"users">; companyId: Id<"companies"> } {
  const checked = requireCapability(capability, "employer.companySettings", {});
  const actor = requireActor(checked);
  return { actorId: actor.userId, companyId: checked.companyId };
}

const fail = (code: string): never => {
  throw new ConvexError(code);
};

/** A fresh verification token: public by design (it goes in DNS), unique per company and domain. */
function newVerifyToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return VERIFY_TOKEN_PREFIX + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The person's verified work email, or the reason it cannot set up or join a company. */
function workEmail(email: string | null): string {
  if (!email) return fail("work_email_required");
  const domain = emailDomain(email);
  if (!domain) return fail("work_email_required");
  if (isFreeEmailDomain(domain)) return fail("free_email_domain");
  return email;
}

function checkedProfile(input: CompanyProfileInput) {
  const problem = companyProfileProblem(input);
  if (problem) fail(problem);
  return {
    name: visibleText(input.name),
    nameKey: companyNameKey(input.name),
    domain: normalizeDomain(input.domain)!,
    website: input.website.trim(),
    industry: input.industry,
    size: input.size,
    city: visibleText(input.city),
    state: input.state,
  };
}

const companiesWithDomain = (ctx: QueryCtx, domain: string) => ctx.db.query("companies").withIndex("by_domain", (q) => q.eq("domain", domain)).collect();

/**
 * A domain is taken only by a company that VERIFIED it. An unverified claim never blocks anyone, so a person with a
 * mailbox at a domain cannot lock its real owner out by claiming it first; the first company to verify keeps it.
 */
async function domainTaken(ctx: QueryCtx, domain: string): Promise<boolean> {
  return (await companiesWithDomain(ctx, domain)).some((row) => row.domainVerified);
}

/**
 * Called right after a company verified `domain` (so it is skipped as verified): every unverified company claiming the
 * domain loses the claim and is told why. Verification is refused while another company holds the domain verified, so
 * no other row should be verified; one that is (old data) is still never touched.
 */
export async function releaseOtherClaims(ctx: MutationCtx, domain: string): Promise<void> {
  for (const row of await companiesWithDomain(ctx, domain)) {
    if (row.domainVerified) continue;
    await ctx.db.patch(row._id, { domain: undefined, verifyToken: undefined, lastCheckAt: undefined });
    await note(ctx, row._id, "system", "Domain claim released", `Another company verified control of ${domain}, so this company's claim to it was removed. If ${domain} is your company's domain, contact support.`);
    await appendAudit(ctx, { actorId: "system", action: "company.domain.released", targetKind: "company", targetId: row._id });
    await appendCompanyAudit(ctx, { companyId: row._id, area: "company", action: "company.domain.released", changes: [{ field: "domain", from: domain, to: "" }] });
  }
}

/** A company name as an audit field: control characters as spaces, at most 128 UTF-16 units, whole characters only. */
function auditText(text: string): string {
  let out = "";
  for (const ch of text.replace(/[\u0000-\u001f\u007f]/g, " ")) {
    if (out.length + ch.length > 128) break;
    out += ch;
  }
  return out;
}

/** Whether the person who sent the invitation is still an active Admin of its company: if not, it no longer stands. */
async function inviterIsAdmin(ctx: QueryCtx, invitation: Doc<"invitations">): Promise<boolean> {
  const inviter = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", invitation.companyId).eq("userId", invitation.invitedBy)).first();
  return inviter?.status === "active" && inviter.role === "admin";
}

async function note(ctx: MutationCtx, companyId: Id<"companies">, from: "operator" | "company" | "system", action: string, text?: string): Promise<void> {
  await ctx.db.insert("companyReviewNotes", { companyId, from, action, ...(text ? { text } : {}), at: Date.now() });
}

// ---- Setup: create a company, or accept an invitation ----

export async function createCompany(ctx: MutationCtx, capability: Setup, input: CompanyProfileInput, email: string | null): Promise<{ companyId: Id<"companies"> }> {
  // TODO(RL1): wire the RL1 rate limiter here once its callers land (one bucket per user and per company).
  const actor = setupActor(capability);
  const work = workEmail(email);
  const profile = checkedProfile(input);
  if (!emailMatchesDomain(work, profile.domain)) fail("email_domain_mismatch");
  if (await domainTaken(ctx, profile.domain)) fail("domain_taken");
  // (IN1) A single-company instance has one company: once any company that counts exists (verified or not; a rejected
  // one never counts), no other is set up. Two setups at once both read the same status ranges, so one is retried.
  if (await singleModeSetupClosed(ctx)) fail("instance_has_company");
  const now = Date.now();
  const companyId = await ctx.db.insert("companies", {
    ...profile,
    domainVerified: false,
    status: "unreviewed",
    revealQuota: NEW_COMPANY_REVEAL_QUOTA,
    verifyToken: newVerifyToken(),
    createdAt: now,
  });
  await ctx.db.insert("memberships", { companyId, userId: actor.userId, role: "admin", status: "active", email: work, joinedAt: now });
  // A new company holds no grants yet, so there is nothing for candidates' name blocks to revoke: the gate denies them
  // through the name key from the first request on.
  await appendAudit(ctx, { actorId: actor.userId, action: "company.create", targetKind: "company", targetId: companyId });
  await appendCompanyAudit(ctx, { companyId, actorId: actor.userId, area: "company", action: "company.created" });
  return { companyId };
}

/** Pending invitations to the person's verified email, at companies whose verified domain is that email's. */
export async function readOwnInvitations(ctx: QueryCtx, capability: Setup, email: string | null) {
  setupActor(capability);
  if (!email || isFreeEmailDomain(emailDomain(email) ?? "")) return [];
  const out = [];
  const now = Date.now();
  for (const row of await ctx.db.query("invitations").withIndex("by_email_status", (q) => q.eq("email", email).eq("status", "pending")).collect()) {
    if (!invitationLive(row, now) || !(await inviterIsAdmin(ctx, row))) continue;
    const company = await ctx.db.get(row.companyId);
    if (!company || !company.domainVerified || !company.domain || !emailMatchesDomain(email, company.domain)) continue;
    out.push({ id: row._id, companyName: company.name, role: row.role, createdAt: row.createdAt });
  }
  return out;
}

/**
 * Accept an invitation sent to the person's verified email. Anything that does not match (another person's invitation,
 * a cancelled, accepted or expired one, one whose inviter is no longer an active Admin there, a company whose verified
 * domain is no longer the email's) is the same `not_found`. A hiring-manager invitation whose jobs have all closed is
 * refused with `job_required`, so nobody joins with no job.
 */
export async function acceptInvitation(ctx: MutationCtx, capability: Setup, rawInvitationId: string, email: string | null): Promise<void> {
  // TODO(RL1): wire the RL1 rate limiter here once its callers land (one bucket per user and per company).
  const actor = setupActor(capability);
  const invitationId = ctx.db.normalizeId("invitations", rawInvitationId);
  const invitation = invitationId ? await ctx.db.get(invitationId) : null;
  const company = invitation ? await ctx.db.get(invitation.companyId) : null;
  const domain = email ? emailDomain(email) : null;
  const now = Date.now();
  if (
    !invitation || !company || !email || !domain || isFreeEmailDomain(domain) || !invitationLive(invitation, now) ||
    invitation.email !== email || !company.domainVerified || company.domain !== domain || !(await inviterIsAdmin(ctx, invitation))
  ) {
    return fail("not_found");
  }
  const jobIds: Id<"jobs">[] = [];
  if (invitation.role === "hiring_manager") {
    for (const jobId of invitation.jobIds) {
      const job = await ctx.db.get(jobId);
      if (job && job.companyId === company._id && job.status !== "closed") jobIds.push(jobId);
    }
    if (jobIds.length === 0) fail("job_required");
  }
  const existing = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", company._id).eq("userId", actor.userId)).first();
  if (existing) await ctx.db.patch(existing._id, { role: invitation.role, status: "active", email, joinedAt: now });
  else await ctx.db.insert("memberships", { companyId: company._id, userId: actor.userId, role: invitation.role, status: "active", email, joinedAt: now });
  for (const jobId of jobIds) {
    const access = await ctx.db.query("jobAccess").withIndex("by_job_user", (q) => q.eq("jobId", jobId).eq("userId", actor.userId)).first();
    if (access) await ctx.db.patch(access._id, { status: "active" });
    else await ctx.db.insert("jobAccess", { companyId: company._id, jobId, userId: actor.userId, status: "active" });
  }
  await ctx.db.patch(invitation._id, { status: "accepted", decidedAt: now });
  await appendAudit(ctx, { actorId: actor.userId, action: "team.invitation.accept", targetKind: "invitation", targetId: invitation._id });
  await appendCompanyAudit(ctx, { companyId: company._id, actorId: actor.userId, area: "team", action: "team.joined", changes: [{ field: "member", from: "", to: email }, { field: "role", from: "", to: invitation.role }] });
}

// ---- The company, for its Admins ----

export async function readCompany(ctx: QueryCtx, capability: Settings) {
  const checked = requireCapability(capability, "employer.companySettings", {});
  const me = requireActor(checked).userId;
  const company = (await ctx.db.get(checked.companyId))!;
  const jobs = await ctx.db.query("jobs").withIndex("by_company", (q) => q.eq("companyId", company._id)).collect();
  const members = (await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", company._id)).collect()).filter((m) => m.status === "active");
  const memberRows = [];
  for (const m of members) {
    const jobIds = [];
    if (m.role === "hiring_manager") {
      for (const job of jobs) {
        const access = await ctx.db.query("jobAccess").withIndex("by_job_user", (q) => q.eq("jobId", job._id).eq("userId", m.userId)).first();
        if (access?.status === "active") jobIds.push(job._id);
      }
    }
    memberRows.push({ id: m._id, email: m.email ?? null, role: m.role, you: m.userId === me, jobIds, joinedAt: m.joinedAt ?? null });
  }
  const now = Date.now();
  const invitations = (await ctx.db.query("invitations").withIndex("by_company_status", (q) => q.eq("companyId", company._id).eq("status", "pending")).collect()).filter((row) => invitationLive(row, now)).map((row) => ({
    id: row._id, email: row.email, role: row.role, jobIds: row.jobIds, createdAt: row.createdAt,
  }));
  const notes = await ctx.db.query("companyReviewNotes").withIndex("by_company", (q) => q.eq("companyId", company._id)).collect();
  const verified = company.domainVerified;
  return {
    company: {
      id: company._id,
      name: company.name,
      domain: company.domain ?? null,
      website: company.website,
      industry: company.industry ?? null,
      size: company.size ?? null,
      city: company.city ?? null,
      state: company.state ?? null,
      status: company.status,
      verified,
      verification: verified
        ? { method: company.verifiedMethod ?? null, verifiedAt: company.verifiedAt ?? null }
        : { host: company.domain ? verificationHost(company.domain) : null, token: company.verifyToken ?? null },
      submittedAt: company.submittedAt ?? null,
      hasPublishedJob: jobs.some((job) => job.status === "published"),
      reviewHistory: notes.map((n) => ({ from: n.from, action: n.action, text: n.text ?? null, at: n.at })),
    },
    jobs: jobs.filter((job) => job.status !== "closed").map((job) => ({ id: job._id, status: job.status, title: job.draft.title })),
    team: { members: memberRows, invitations },
  };
}

/**
 * The profile. Renaming sets the name key (and applies candidates' name blocks to it, in scheduled pages); once the
 * company is approved or suspended its name is locked (`name_locked`). A verified domain is locked; an unverified one
 * may change to the editor's own email domain (if no company verified it), which starts verification again.
 */
export async function updateCompanyProfile(ctx: MutationCtx, capability: Settings, input: CompanyProfileInput, email: string | null): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const profile = checkedProfile(input);
  const company = (await ctx.db.get(companyId))!;
  const renamed = profile.name !== company.name;
  if (renamed && NAME_LOCKED_STATUSES.has(company.status)) fail("name_locked");
  const domainChanged = profile.domain !== company.domain;
  if (domainChanged) {
    if (company.domainVerified) fail("domain_locked");
    if (!emailMatchesDomain(email, profile.domain)) fail("email_domain_mismatch");
    if (await domainTaken(ctx, profile.domain)) fail("domain_taken");
  }
  await ctx.db.patch(companyId, {
    ...profile,
    ...(domainChanged ? { verifyToken: newVerifyToken(), lastCheckAt: undefined } : {}),
  });
  if (renamed) {
    await appendAudit(ctx, { actorId, action: "company.rename.from", targetKind: "company", targetId: companyId, reason: auditText(company.name) });
    await appendAudit(ctx, { actorId, action: "company.rename.to", targetKind: "company", targetId: companyId, reason: auditText(profile.name) });
  }
  if (profile.nameKey !== company.nameKey) await applyNameBlocksFrom(ctx, companyId, profile.nameKey, null);
  await appendAudit(ctx, { actorId, action: domainChanged ? "company.profile.domain" : "company.profile", targetKind: "company", targetId: companyId });
  // (E1) The company's own audit log gets only what changed: a save that changes nothing adds nothing there.
  const changes = PROFILE_FIELDS.filter((field) => (profile[field] ?? "") !== (company[field] ?? "")).map((field) => ({ field, from: company[field] ?? "", to: profile[field] ?? "" }));
  if (changes.length > 0) await appendCompanyAudit(ctx, { companyId, actorId, area: "company", action: "company.profile", changes });
}

/** The profile fields an Admin edits, in form order (the company audit log lists changes in this order). */
const PROFILE_FIELDS = ["name", "domain", "website", "industry", "size", "city", "state"] as const;

export async function submitForReview(ctx: MutationCtx, capability: Settings): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  // (IN1) A single-company instance has no operator review: its company is approved once its domain is verified.
  if ((await instanceMode(ctx)) === "single") fail("single_company_instance");
  const company = (await ctx.db.get(companyId))!;
  if (!company.domainVerified) fail("domain_unverified");
  const jobs = await ctx.db.query("jobs").withIndex("by_company", (q) => q.eq("companyId", companyId)).collect();
  if (!jobs.some((job) => job.status === "published")) fail("published_job_required");
  if (company.status !== "unreviewed" || company.submittedAt !== undefined) fail("invalid_transition");
  await ctx.db.patch(companyId, { submittedAt: Date.now() });
  await note(ctx, companyId, "company", "Company submitted for review");
  await appendAudit(ctx, { actorId, action: "company.review.submit", targetKind: "company", targetId: companyId });
  await appendCompanyAudit(ctx, { companyId, actorId, area: "company", action: "company.review.submit" });
}

/** Answer the reviewer's question: a `needs-info` company goes back to review. */
export async function replyToReviewer(ctx: MutationCtx, capability: Settings, text: string): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const company = (await ctx.db.get(companyId))!;
  if (company.status !== "needs-info") fail("invalid_transition");
  const problem = reviewReplyProblem(text);
  if (problem) fail(problem);
  await ctx.db.patch(companyId, { status: "unreviewed", submittedAt: Date.now() });
  await note(ctx, companyId, "company", "Company replied", visibleText(text));
  await appendAudit(ctx, { actorId, action: "company.review.reply", targetKind: "company", targetId: companyId });
  await appendCompanyAudit(ctx, { companyId, actorId, area: "company", action: "company.review.reply" });
}

// ---- Team ----

export async function inviteTeammate(
  ctx: MutationCtx,
  capability: Settings,
  input: { email: string; role: InviteRole; jobIds: readonly string[] },
): Promise<{ invitationId: Id<"invitations"> }> {
  // TODO(RL1): wire the RL1 rate limiter here once its callers land (one bucket per user and per company).
  const { actorId, companyId } = settingsCompany(capability);
  const company = (await ctx.db.get(companyId))!;
  if (!company.domainVerified || !company.domain) return fail("domain_unverified");
  const problem = inviteProblem({ email: input.email, role: input.role, jobIds: input.jobIds, companyDomain: company.domain });
  if (problem) fail(problem);
  const email = input.email.trim().toLowerCase();
  // Admins and Recruiters see every job (Z1), so job access is stored for hiring managers only.
  const jobIds: Id<"jobs">[] = [];
  if (input.role === "hiring_manager") {
    for (const raw of input.jobIds) {
      const jobId = ctx.db.normalizeId("jobs", raw);
      const job = jobId ? await ctx.db.get(jobId) : null;
      if (!job || job.companyId !== companyId || job.status === "closed") fail("job_not_found");
      if (!jobIds.includes(jobId!)) jobIds.push(jobId!);
    }
  }
  const members = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", companyId)).collect();
  if (members.some((m) => m.status === "active" && m.email === email)) fail("already_member");
  const now = Date.now();
  const pending = await ctx.db.query("invitations").withIndex("by_company_status", (q) => q.eq("companyId", companyId).eq("status", "pending")).collect();
  const live = pending.filter((row) => invitationLive(row, now));
  if (live.some((row) => row.email === email)) fail("already_invited");
  if (live.length >= MAX_PENDING_INVITES) fail("invite_limit");
  // A lapsed invitation to the same email is marked expired: the new one replaces it.
  for (const row of pending) if (row.email === email) await ctx.db.patch(row._id, { status: "expired", decidedAt: now });
  const invitationId = await ctx.db.insert("invitations", { companyId, email, role: input.role, jobIds, status: "pending", invitedBy: actorId, createdAt: now, expiresAt: now + INVITE_TTL_MS });
  await appendAudit(ctx, { actorId, action: `team.invite.${input.role}`, targetKind: "invitation", targetId: invitationId });
  await appendCompanyAudit(ctx, { companyId, actorId, area: "team", action: "team.invited", changes: [{ field: "member", from: "", to: email }, { field: "role", from: "", to: input.role }] });
  return { invitationId };
}

export async function cancelInvitation(ctx: MutationCtx, capability: Settings, rawInvitationId: string): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const invitationId = ctx.db.normalizeId("invitations", rawInvitationId);
  const invitation = invitationId ? await ctx.db.get(invitationId) : null;
  if (!invitation || invitation.companyId !== companyId || invitation.status !== "pending") return fail("not_found");
  await ctx.db.patch(invitation._id, { status: "cancelled", decidedAt: Date.now() });
  await appendAudit(ctx, { actorId, action: "team.invitation.cancel", targetKind: "invitation", targetId: invitation._id });
  await appendCompanyAudit(ctx, { companyId, actorId, area: "team", action: "team.invite.cancelled", changes: [{ field: "member", from: invitation.email, to: "" }] });
}

/** Remove a member: their access ends at once (authz reads memberships on every request) and their job assignments end. */
export async function removeMember(ctx: MutationCtx, capability: Settings, rawMembershipId: string): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const membershipId = ctx.db.normalizeId("memberships", rawMembershipId);
  const membership = membershipId ? await ctx.db.get(membershipId) : null;
  if (!membership || membership.companyId !== companyId || membership.status !== "active") return fail("not_found");
  // Only an Admin removes, and never themselves, so an Admin always remains: the company can't lose its last one.
  if (membership.userId === actorId) fail("cannot_remove_self");
  await ctx.db.patch(membership._id, { status: "removed" });
  for (const job of await ctx.db.query("jobs").withIndex("by_company", (q) => q.eq("companyId", companyId)).collect()) {
    const access = await ctx.db.query("jobAccess").withIndex("by_job_user", (q) => q.eq("jobId", job._id).eq("userId", membership.userId)).first();
    if (access && access.status === "active") await ctx.db.patch(access._id, { status: "removed" });
  }
  await appendAudit(ctx, { actorId, action: "team.member.remove", targetKind: "membership", targetId: membership._id });
  await appendCompanyAudit(ctx, { companyId, actorId, area: "team", action: "team.removed", changes: [{ field: "member", from: membership.email ?? "", to: "" }] });
  // TODO(R2): removing someone can leave the second OK for reveals on with fewer than two active Admins or Recruiters
  // (it needs two to turn on, but stays on). R2 must treat "on with fewer than two eligible approvers" safely: a reveal
  // waits rather than skipping the second OK, and the page says no one can approve until another teammate joins.
  // (E1) A removed Admin no longer approves job requests: clear them as the named approver (authorize would fall back to
  // any Admin anyway), so rejoining later doesn't silently make them the approver again.
  const settings = await ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", companyId)).first();
  if (settings?.jobRequestApproverId === membership.userId) {
    await ctx.db.patch(settings._id, { jobRequestApproverId: undefined });
    await appendAudit(ctx, { actorId, action: "settings.approver.cleared", targetKind: "company", targetId: companyId });
    await appendCompanyAudit(ctx, { companyId, actorId, area: "approvals", action: "approver.cleared", changes: [{ field: "jobRequestApprover", from: membership.email ?? "a former teammate", to: "any" }] });
  }
}

// ---- The page: what the signed-in recruiter sees ----

export type CompanyHome =
  | {
      state: "none";
      email: string | null;
      canCreate: boolean;
      blocked: "work_email_required" | "free_email_domain" | "instance_has_company" | null;
      /** (IN1) The instance mode, for the page's steps and wording only (the server decides everything). */
      mode: InstanceMode;
      /** (IN1) On a single-company instance whose company is approved: that company's name (setup is closed). */
      runFor: string | null;
      invitations: Awaited<ReturnType<typeof readOwnInvitations>>;
    }
  | ({ state: "admin"; mode: InstanceMode; gettingStarted: { steps: GettingStartedStep[]; dismissed: boolean } } & Awaited<ReturnType<typeof readCompany>>)
  | { state: "member"; companyName: string; role: Doc<"memberships">["role"] }
  | { state: "forbidden" };

export async function companyHome(ctx: QueryCtx): Promise<CompanyHome> {
  const setup = await authorize(ctx, { op: "employer.companySetup" });
  if (setup.allowed) {
    const email = await verifiedEmail(ctx);
    const domain = email ? emailDomain(email) : null;
    // The company is named only once it is approved (an unverified claim's name is not shown to anyone else).
    const runFor = await singleInstanceCompany(ctx);
    const closed = await singleModeSetupClosed(ctx);
    const blocked = !email || !domain ? "work_email_required" : isFreeEmailDomain(domain) ? "free_email_domain" : closed ? "instance_has_company" : null;
    return { state: "none", email, canCreate: blocked === null, blocked, mode: await instanceMode(ctx), runFor: runFor?.name ?? null, invitations: await readOwnInvitations(ctx, setup.capability, email) };
  }
  // Anyone else (a candidate, an operator, no session) gets the same bare state and nothing more.
  if (setup.reason !== "already_member") return { state: "forbidden" };
  const self = await authorize(ctx, { op: "self.account" });
  if (!self.allowed) return { state: "forbidden" };
  // (WS1 follow-up) A bounded read: an active membership past the scan is not found, and the caller gets the bare state.
  const membership = await activeMembership(ctx, self.capability.actor.userId);
  if (!membership) return { state: "forbidden" };
  const settings = await authorize(ctx, { op: "employer.companySettings", companyId: membership.companyId });
  if (settings.allowed) {
    const company = (await ctx.db.get(membership.companyId))!;
    // (WS1) Getting started, read from the company's real state; the dismissal is this Admin's own.
    const gettingStarted = { steps: gettingStartedSteps(company), dismissed: await gettingStartedDismissed(ctx, self.capability.actor.userId) };
    return { state: "admin", mode: await instanceMode(ctx), gettingStarted, ...(await readCompany(ctx, settings.capability)) };
  }
  const company = await ctx.db.get(membership.companyId);
  return { state: "member", companyName: company?.name ?? "", role: membership.role };
}

// ---- Domain verification: begun and recorded here, checked through packages/egress by employer/domainCheck.ts ----


/** Internal: called by the check action with the caller's identity. Records the attempt time and returns what to check. */
export const beginDomainCheck = internalMutation({
  args: { companyId: v.id("companies"), now: v.number() },
  handler: async (ctx, { companyId, now }): Promise<{ domain: string; token: string }> => {
    settingsCompany(await requireCompanyAdmin(ctx, companyId));
    const company = (await ctx.db.get(companyId))!;
    if (company.domainVerified) return fail("already_verified");
    if (!company.domain || !company.verifyToken) return fail("invalid_transition");
    if (company.lastCheckAt !== undefined && now - company.lastCheckAt < DOMAIN_CHECK_INTERVAL_MS) return fail("check_too_soon");
    await ctx.db.patch(companyId, { lastCheckAt: now });
    return { domain: company.domain, token: company.verifyToken };
  },
});

/**
 * Internal, and the only writer of `domainVerified: true`: called by the check action after egress found the token, for
 * the domain and token the check began with. A profile change during the check (new domain, new token) refuses it.
 */
export const recordDomainCheck = internalMutation({
  args: { companyId: v.id("companies"), domain: v.string(), token: v.string(), method: v.union(v.literal("dns_txt"), v.literal("well_known")) },
  handler: async (ctx, { companyId, domain, token, method }): Promise<void> => {
    const { actorId } = settingsCompany(await requireCompanyAdmin(ctx, companyId));
    const company = (await ctx.db.get(companyId))!;
    if (company.domainVerified) return;
    // (IN1 follow-up) A rejected company never verifies a domain: verifying would release every other company's
    // unverified claim to that domain (`releaseOtherClaims`), so a rejected squatter could strip a later company's claim.
    if (company.status === "rejected") fail("company_rejected");
    if (company.domain !== domain || company.verifyToken !== token) fail("check_stale");
    if (await domainTaken(ctx, domain)) fail("domain_taken");
    // (IN1) On a single-company instance already run for a company, no other company verifies a domain here. (The
    // instance company itself is verified, so it returned above.)
    if (await singleInstanceCompany(ctx)) fail("instance_has_company");
    await ctx.db.patch(companyId, { domainVerified: true, verifiedAt: Date.now(), verifiedMethod: method });
    await appendAudit(ctx, { actorId, action: `company.domain.verified.${method}`, targetKind: "company", targetId: companyId });
    await appendCompanyAudit(ctx, { companyId, actorId, area: "company", action: "company.domain.verified", changes: [{ field: "domain", from: "", to: domain }] });
    await releaseOtherClaims(ctx, domain);
    // (IN1) A single-company instance approves the company now, with no operator review.
    await approveSingleCompany(ctx, (await ctx.db.get(companyId))!);
  },
});

/**
 * Candidates who blocked `nameKey` lose their active grants at the company: one page of name blocks with one read of
 * the company's active grants, then the next page is scheduled. A rename runs the first page in its own transaction.
 * The gate already denies them through the live name key; this only ends grants. It runs even if the company was
 * renamed again meanwhile: revoking for an earlier name is harmless, and skipping would leave that name's grants.
 */
async function applyNameBlocksFrom(ctx: MutationCtx, companyId: Id<"companies">, nameKey: string, cursor: string | null): Promise<void> {
  const page = await ctx.db.query("nameBlocks").withIndex("by_name_key", (q) => q.eq("nameKey", nameKey)).paginate({ numItems: NAME_BLOCK_PAGE, cursor });
  const blocked = new Set<string>(page.page.map((block) => block.candidateId));
  const grants = await ctx.db.query("revealGrants").withIndex("by_company", (q) => q.eq("companyId", companyId).eq("status", "active")).collect();
  for (const grant of grants) if (blocked.has(grant.candidateId)) await ctx.db.patch(grant._id, { status: "revoked" });
  if (!page.isDone) await ctx.scheduler.runAfter(0, internal.authz.companies.applyNameBlocksToCompany, { companyId, nameKey, cursor: page.continueCursor });
}

/** Internal (scheduled by `applyNameBlocksFrom` only): the next page of a rename's name blocks. */
export const applyNameBlocksToCompany = internalMutation({
  args: { companyId: v.id("companies"), nameKey: v.string(), cursor: v.string() },
  handler: (ctx, { companyId, nameKey, cursor }) => applyNameBlocksFrom(ctx, companyId, nameKey, cursor),
});
