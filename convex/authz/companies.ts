import {
  MAX_PENDING_INVITES,
  VERIFY_TOKEN_PREFIX,
  companyNameKey,
  companyProfileProblem,
  emailDomain,
  emailMatchesDomain,
  inviteProblem,
  isFreeEmailDomain,
  normalizeDomain,
  reviewReplyProblem,
  verificationHost,
  visibleText,
  type CompanyProfileInput,
  type InviteRole,
} from "@truthboard/core";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "../_generated/server";
import { verifiedEmail } from "../identity/verifiedEmail";
import { revokeGrants } from "./candidateAccount";
import { FORBIDDEN, type Capability } from "./contract";
import { requireActor, requireCapability } from "./guards";
import { authorize } from "./index";
import { requireCompanyAdmin } from "./employer";
import { appendAudit } from "./logs";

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

async function domainTaken(ctx: QueryCtx, domain: string, except?: Id<"companies">): Promise<boolean> {
  const rows = await ctx.db.query("companies").withIndex("by_domain", (q) => q.eq("domain", domain)).collect();
  return rows.some((row) => row._id !== except);
}

/** Candidates who blocked this name key lose their active grants at this company (C4 name blocks, J1 rename). */
async function applyNameBlocksTo(ctx: MutationCtx, companyId: Id<"companies">, nameKey: string): Promise<void> {
  if (!nameKey) return;
  for (const block of await ctx.db.query("nameBlocks").withIndex("by_name_key", (q) => q.eq("nameKey", nameKey)).collect()) {
    await revokeGrants(ctx, companyId, block.candidateId);
  }
}

async function note(ctx: MutationCtx, companyId: Id<"companies">, from: "operator" | "company", action: string, text?: string): Promise<void> {
  await ctx.db.insert("companyReviewNotes", { companyId, from, action, ...(text ? { text } : {}), at: Date.now() });
}

// ---- Setup: create a company, or accept an invitation ----

export async function createCompany(ctx: MutationCtx, capability: Setup, input: CompanyProfileInput, email: string | null): Promise<{ companyId: Id<"companies"> }> {
  const actor = setupActor(capability);
  const work = workEmail(email);
  const profile = checkedProfile(input);
  if (!emailMatchesDomain(work, profile.domain)) fail("email_domain_mismatch");
  if (await domainTaken(ctx, profile.domain)) fail("domain_taken");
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
  return { companyId };
}

/** Pending invitations to the person's verified email, at companies whose verified domain is that email's. */
export async function readOwnInvitations(ctx: QueryCtx, capability: Setup, email: string | null) {
  setupActor(capability);
  if (!email || isFreeEmailDomain(emailDomain(email) ?? "")) return [];
  const out = [];
  for (const row of await ctx.db.query("invitations").withIndex("by_email_status", (q) => q.eq("email", email).eq("status", "pending")).collect()) {
    const company = await ctx.db.get(row.companyId);
    if (!company || !company.domainVerified || !company.domain || !emailMatchesDomain(email, company.domain)) continue;
    out.push({ id: row._id, companyName: company.name, role: row.role, createdAt: row.createdAt });
  }
  return out;
}

/**
 * Accept an invitation sent to the person's verified email. Anything that does not match (another person's invitation,
 * a cancelled or accepted one, a company whose verified domain is no longer the email's) is the same `not_found`.
 */
export async function acceptInvitation(ctx: MutationCtx, capability: Setup, rawInvitationId: string, email: string | null): Promise<void> {
  const actor = setupActor(capability);
  const invitationId = ctx.db.normalizeId("invitations", rawInvitationId);
  const invitation = invitationId ? await ctx.db.get(invitationId) : null;
  const company = invitation ? await ctx.db.get(invitation.companyId) : null;
  const domain = email ? emailDomain(email) : null;
  if (
    !invitation || !company || !email || !domain || isFreeEmailDomain(domain) || invitation.status !== "pending" ||
    invitation.email !== email || !company.domainVerified || company.domain !== domain
  ) {
    return fail("not_found");
  }
  const now = Date.now();
  const existing = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", company._id).eq("userId", actor.userId)).first();
  if (existing) await ctx.db.patch(existing._id, { role: invitation.role, status: "active", email, joinedAt: now });
  else await ctx.db.insert("memberships", { companyId: company._id, userId: actor.userId, role: invitation.role, status: "active", email, joinedAt: now });
  if (invitation.role === "hiring_manager") {
    for (const jobId of invitation.jobIds) {
      const job = await ctx.db.get(jobId);
      if (!job || job.companyId !== company._id || job.status === "closed") continue;
      const access = await ctx.db.query("jobAccess").withIndex("by_job_user", (q) => q.eq("jobId", jobId).eq("userId", actor.userId)).first();
      if (access) await ctx.db.patch(access._id, { status: "active" });
      else await ctx.db.insert("jobAccess", { companyId: company._id, jobId, userId: actor.userId, status: "active" });
    }
  }
  await ctx.db.patch(invitation._id, { status: "accepted", decidedAt: now });
  await appendAudit(ctx, { actorId: actor.userId, action: "team.invitation.accept", targetKind: "invitation", targetId: invitation._id });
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
  const invitations = (await ctx.db.query("invitations").withIndex("by_company_status", (q) => q.eq("companyId", company._id).eq("status", "pending")).collect()).map((row) => ({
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
    jobs: jobs.filter((job) => job.status !== "closed").map((job) => ({ id: job._id, status: job.status })),
    team: { members: memberRows, invitations },
  };
}

/**
 * The profile. Renaming sets the name key (and applies candidates' name blocks to it). A verified domain is locked; an
 * unverified one may change to the editor's own email domain, which starts verification again with a new token.
 */
export async function updateCompanyProfile(ctx: MutationCtx, capability: Settings, input: CompanyProfileInput, email: string | null): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const profile = checkedProfile(input);
  const company = (await ctx.db.get(companyId))!;
  const domainChanged = profile.domain !== company.domain;
  if (domainChanged) {
    if (company.domainVerified) fail("domain_locked");
    if (!emailMatchesDomain(email, profile.domain)) fail("email_domain_mismatch");
    if (await domainTaken(ctx, profile.domain, companyId)) fail("domain_taken");
  }
  await ctx.db.patch(companyId, {
    ...profile,
    ...(domainChanged ? { verifyToken: newVerifyToken(), lastCheckAt: undefined } : {}),
  });
  if (profile.nameKey !== company.nameKey) await applyNameBlocksTo(ctx, companyId, profile.nameKey);
  await appendAudit(ctx, { actorId, action: domainChanged ? "company.profile.domain" : "company.profile", targetKind: "company", targetId: companyId });
}

export async function submitForReview(ctx: MutationCtx, capability: Settings): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const company = (await ctx.db.get(companyId))!;
  if (!company.domainVerified) fail("domain_unverified");
  const jobs = await ctx.db.query("jobs").withIndex("by_company", (q) => q.eq("companyId", companyId)).collect();
  if (!jobs.some((job) => job.status === "published")) fail("published_job_required");
  if (company.status !== "unreviewed" || company.submittedAt !== undefined) fail("invalid_transition");
  await ctx.db.patch(companyId, { submittedAt: Date.now() });
  await note(ctx, companyId, "company", "Company submitted for review");
  await appendAudit(ctx, { actorId, action: "company.review.submit", targetKind: "company", targetId: companyId });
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
}

// ---- Team ----

export async function inviteTeammate(
  ctx: MutationCtx,
  capability: Settings,
  input: { email: string; role: InviteRole; jobIds: readonly string[] },
): Promise<{ invitationId: Id<"invitations"> }> {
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
  const pending = await ctx.db.query("invitations").withIndex("by_company_status", (q) => q.eq("companyId", companyId).eq("status", "pending")).collect();
  if (pending.some((row) => row.email === email)) fail("already_invited");
  if (pending.length >= MAX_PENDING_INVITES) fail("invite_limit");
  const invitationId = await ctx.db.insert("invitations", { companyId, email, role: input.role, jobIds, status: "pending", invitedBy: actorId, createdAt: Date.now() });
  await appendAudit(ctx, { actorId, action: `team.invite.${input.role}`, targetKind: "invitation", targetId: invitationId });
  return { invitationId };
}

export async function cancelInvitation(ctx: MutationCtx, capability: Settings, rawInvitationId: string): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const invitationId = ctx.db.normalizeId("invitations", rawInvitationId);
  const invitation = invitationId ? await ctx.db.get(invitationId) : null;
  if (!invitation || invitation.companyId !== companyId || invitation.status !== "pending") return fail("not_found");
  await ctx.db.patch(invitation._id, { status: "cancelled", decidedAt: Date.now() });
  await appendAudit(ctx, { actorId, action: "team.invitation.cancel", targetKind: "invitation", targetId: invitation._id });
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
}

// ---- The page: what the signed-in recruiter sees ----

export type CompanyHome =
  | { state: "none"; email: string | null; canCreate: boolean; blocked: "work_email_required" | "free_email_domain" | null; invitations: Awaited<ReturnType<typeof readOwnInvitations>> }
  | ({ state: "admin" } & Awaited<ReturnType<typeof readCompany>>)
  | { state: "member"; companyName: string; role: Doc<"memberships">["role"] }
  | { state: "forbidden" };

export async function companyHome(ctx: QueryCtx): Promise<CompanyHome> {
  const setup = await authorize(ctx, { op: "employer.companySetup" });
  if (setup.allowed) {
    const email = await verifiedEmail(ctx);
    const domain = email ? emailDomain(email) : null;
    const blocked = !email || !domain ? "work_email_required" : isFreeEmailDomain(domain) ? "free_email_domain" : null;
    return { state: "none", email, canCreate: blocked === null, blocked, invitations: await readOwnInvitations(ctx, setup.capability, email) };
  }
  // Anyone else (a candidate, an operator, no session) gets the same bare state and nothing more.
  if (setup.reason !== "already_member") return { state: "forbidden" };
  const self = await authorize(ctx, { op: "self.account" });
  if (!self.allowed) return { state: "forbidden" };
  const membership = (await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", self.capability.actor.userId)).collect()).find((m) => m.status === "active")!;
  const settings = await authorize(ctx, { op: "employer.companySettings", companyId: membership.companyId });
  if (settings.allowed) return { state: "admin", ...(await readCompany(ctx, settings.capability)) };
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
    if (company.domain !== domain || company.verifyToken !== token) fail("check_stale");
    await ctx.db.patch(companyId, { domainVerified: true, verifiedAt: Date.now(), verifiedMethod: method });
    await appendAudit(ctx, { actorId, action: `company.domain.verified.${method}`, targetKind: "company", targetId: companyId });
  },
});
