import { companyMessage } from "@truthboard/core";
import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation, type MutationCtx } from "../_generated/server";
import { FORBIDDEN, type RequestFor } from "./contract";
import { authorize } from "./index";
import { appendCompanyAudit } from "./companyAudit";
import { closePublishedJob } from "./employerJobs";
import { appendAudit } from "./logs";
import { companyApprovalRoute, instanceMode } from "./instance";

/**
 * Operator company review, quota, suspension and reinstatement. Every function authorizes, changes state and
 * writes its audit entry in one transaction; a refusal changes and logs nothing. Operator READS are mutations
 * only because each read must leave an audit entry. Nothing here touches candidate data.
 */

/**
 * (AC1 follow-up) How many published jobs left on a closed company the queue counts, per company: a bounded read.
 * A closure skips a job only after failing to close it three times, so a real count is tiny.
 */
export const JOBS_LEFT_OPEN_CAP = 100;

/** PROVISIONAL bounds for a company's daily reveal quota. Ray to confirm. */
export const REVEAL_QUOTA_BOUNDS = { min: 0, max: 50 } as const;

const status = v.union(v.literal("unreviewed"), v.literal("approved"), v.literal("rejected"), v.literal("needs-info"), v.literal("suspended"), v.literal("closed"));

async function operatorOnly(ctx: MutationCtx, request: RequestFor<"operator.companyQueue" | "operator.companyMetadata" | "operator.manageCompany">) {
  const decision = await authorize(ctx, request);
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return decision.capability.actor;
}

/**
 * (J1) A decision as the company sees it in its review history: the plain action, plus the operator's optional
 * message to the company (prototype company.js: the reviewer's note is shown "so the company knows why"). The
 * operator's internal reason is a separate field that goes to the audit log only and never reaches the company.
 */
const REVIEW_LABEL = { approved: "Approved", rejected: "Rejected", "needs-info": "Needs info" } as const;
/** Statuses that wait for the operator's review: listed in the queue only once the company was submitted. */
const AWAITING_REVIEW: ReadonlySet<string> = new Set(["unreviewed", "needs-info"]);
async function companyNote(ctx: MutationCtx, companyId: Id<"companies">, action: string, message: string | null) {
  await ctx.db.insert("companyReviewNotes", { companyId, from: "operator", action, ...(message ? { text: message } : {}), at: Date.now() });
}

/** The optional company-facing message, checked before anything changes. */
function messageFor(message: string | undefined): string | null {
  const checked = companyMessage(message);
  if ("problem" in checked) throw new ConvexError(checked.problem);
  return checked.message;
}

function requireReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) throw new ConvexError("reason_required");
  return trimmed;
}

async function jobsLeftOpen(ctx: MutationCtx, companyId: Id<"companies">): Promise<number> {
  const published = await ctx.db.query("jobs").withIndex("by_company_status", (q) => q.eq("companyId", companyId).eq("status", "published")).take(JOBS_LEFT_OPEN_CAP);
  return published.length;
}

export const queue = mutation({
  args: { status: v.optional(status) },
  handler: async (ctx, { status: wanted }) => {
    const actor = await operatorOnly(ctx, { op: "operator.companyQueue" });
    // (IN1) On a single-company instance an unverified company holds setup, so the operator must be able to reach it to
    // reject it: every company is listed whether or not it was submitted (a verified one is approved, never waiting).
    const single = companyApprovalRoute(await instanceMode(ctx)) !== "operator_review";
    // (SC1) Through an index: one status by `by_status`, the whole queue by creation time (oldest first either way).
    const companies = wanted === undefined
      ? await ctx.db.query("companies").withIndex("by_creation_time").collect() // full-read: the operator asked for the whole review queue
      : await ctx.db.query("companies").withIndex("by_status", (q) => q.eq("status", wanted)).collect();
    await appendAudit(ctx, { actorId: actor.userId, action: "company.queue.read", targetKind: "queue", targetId: wanted ?? "all" });
    // (J1) A company waiting for review (unreviewed, needs-info) is listed once its Admin submitted it (verified domain,
    // a published job). Approved, rejected and suspended companies are always listed, submitted or not (e.g. approved
    // automatically on a single-company instance), so the operator can always reach Suspend and Reinstate.
    const rows = [];
    for (const company of companies) {
      if (AWAITING_REVIEW.has(company.status) && company.submittedAt === undefined && !single) continue;
      rows.push({
        id: company._id,
        name: company.name,
        website: company.website,
        domainVerified: company.domainVerified,
        status: company.status,
        revealQuota: company.revealQuota,
        // (AC1 follow-up) A closed company's published jobs its closure couldn't close, for the operator to close;
        // null for any other company (its published jobs are simply open).
        jobsLeftOpen: company.status === "closed" ? await jobsLeftOpen(ctx, company._id) : null,
      });
    }
    return rows;
  },
});

export const view = mutation({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => {
    const actor = await operatorOnly(ctx, { op: "operator.companyMetadata", companyId });
    const company = (await ctx.db.get(companyId))!;
    const jobs = await ctx.db.query("jobs").withIndex("by_company", (q) => q.eq("companyId", companyId)).collect();
    const memberships = await ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", companyId)).collect();
    const active = { admin: 0, recruiter: 0, hiring_manager: 0, viewer: 0 };
    let removed = 0;
    for (const membership of memberships) {
      if (membership.status === "active") active[membership.role] += 1;
      else removed += 1;
    }
    await appendAudit(ctx, { actorId: actor.userId, action: "company.view", targetKind: "company", targetId: companyId });
    return {
      company: { id: company._id, name: company.name, website: company.website, domainVerified: company.domainVerified, status: company.status, revealQuota: company.revealQuota },
      jobs: jobs.map((job) => ({ id: job._id, status: job.status })),
      memberships: { active, removed },
    };
  },
});

export const review = mutation({
  args: {
    companyId: v.id("companies"),
    outcome: v.union(v.literal("approved"), v.literal("rejected"), v.literal("needs-info")),
    reason: v.string(),
    message: v.optional(v.string()),
  },
  handler: async (ctx, { companyId, outcome, reason, message }) => {
    const actor = await operatorOnly(ctx, { op: "operator.manageCompany", companyId });
    const why = requireReason(reason);
    const toCompany = messageFor(message);
    const company = (await ctx.db.get(companyId))!;
    const single = companyApprovalRoute(await instanceMode(ctx)) !== "operator_review";
    if (single) {
      // A single-company instance has no operator review (spec 14.1): its company is approved on domain verification.
      // (IN1) The one exception: rejecting an unverified company, which would otherwise hold setup for good (a squatter).
      // The company is told why, so the message is required.
      if (outcome !== "rejected" || company.domainVerified) throw new ConvexError("single_company_instance");
      if (!toCompany) throw new ConvexError("message_required");
    }
    if (company.status !== "unreviewed" && company.status !== "needs-info") throw new ConvexError("invalid_transition");
    // (J1) Only a company its Admin submitted, with its domain verified, can be reviewed. (IN1) On a single-company
    // instance only the rejection above reaches here, for an unverified company that was never submitted.
    if (!single) {
      if (company.submittedAt === undefined) throw new ConvexError("not_submitted");
      if (!company.domainVerified) throw new ConvexError("domain_unverified");
    }
    await ctx.db.patch(companyId, { status: outcome });
    await companyNote(ctx, companyId, REVIEW_LABEL[outcome], toCompany);
    await appendAudit(ctx, { actorId: actor.userId, action: `company.review.${outcome}`, targetKind: "company", targetId: companyId, reason: why });
    // (E1) The company's own audit log: Truthboard, the outcome and the status change. Never the internal reason.
    await appendCompanyAudit(ctx, { companyId, area: "company", action: `company.review.${outcome}`, changes: [{ field: "status", from: company.status, to: outcome }] });
  },
});

export const setQuota = mutation({
  args: { companyId: v.id("companies"), quota: v.number(), reason: v.string() },
  handler: async (ctx, { companyId, quota, reason }) => {
    const actor = await operatorOnly(ctx, { op: "operator.manageCompany", companyId });
    const why = requireReason(reason);
    if (!Number.isInteger(quota) || quota < REVEAL_QUOTA_BOUNDS.min || quota > REVEAL_QUOTA_BOUNDS.max) throw new ConvexError("quota_out_of_bounds");
    // `quota + 0` turns negative zero into plain zero.
    await ctx.db.patch(companyId, { revealQuota: quota + 0 });
    await appendAudit(ctx, { actorId: actor.userId, action: "company.quota.set", targetKind: "company", targetId: companyId, reason: why });
  },
});

async function revokeActiveGrants(ctx: MutationCtx, companyId: Id<"companies">) {
  const active = await ctx.db.query("revealGrants").withIndex("by_company", (q) => q.eq("companyId", companyId).eq("status", "active")).collect();
  for (const grant of active) await ctx.db.patch(grant._id as Id<"revealGrants">, { status: "revoked" });
}

/** Suspension revokes this company's active reveal grants for good. Nothing in this file ever re-activates one. */
export const suspend = mutation({
  args: { companyId: v.id("companies"), reason: v.string(), message: v.optional(v.string()) },
  handler: async (ctx, { companyId, reason, message }) => {
    const actor = await operatorOnly(ctx, { op: "operator.manageCompany", companyId });
    const why = requireReason(reason);
    const toCompany = messageFor(message);
    // (IN1) A single-company instance has no suspension by the approval rules: switch to multiple companies first.
    if (companyApprovalRoute(await instanceMode(ctx)) !== "operator_review") throw new ConvexError("single_company_instance");
    const company = (await ctx.db.get(companyId))!;
    // AC1: a closed company is final.
    if (company.status === "suspended" || company.status === "closed") throw new ConvexError("invalid_transition");
    await ctx.db.patch(companyId, { status: "suspended", statusBeforeSuspension: company.status });
    await revokeActiveGrants(ctx, companyId);
    await companyNote(ctx, companyId, "Suspended", toCompany);
    await appendAudit(ctx, { actorId: actor.userId, action: "company.suspend", targetKind: "company", targetId: companyId, reason: why });
    await appendCompanyAudit(ctx, { companyId, area: "company", action: "company.suspended", changes: [{ field: "status", from: company.status, to: "suspended" }] });
  },
});

/**
 * Returns to the status held before suspension (needs-info if unknown), and never restores revoked grants.
 * Suspension already revoked every grant, so any grant active now was created during the suspension: revoke it too.
 */
export const reinstate = mutation({
  args: { companyId: v.id("companies"), reason: v.string(), message: v.optional(v.string()) },
  handler: async (ctx, { companyId, reason, message }) => {
    const actor = await operatorOnly(ctx, { op: "operator.manageCompany", companyId });
    const why = requireReason(reason);
    const toCompany = messageFor(message);
    const company = (await ctx.db.get(companyId))!;
    if (company.status !== "suspended") throw new ConvexError("invalid_transition");
    await revokeActiveGrants(ctx, companyId);
    await ctx.db.patch(companyId, { status: company.statusBeforeSuspension ?? "needs-info", statusBeforeSuspension: undefined });
    await companyNote(ctx, companyId, "Reinstated", toCompany);
    await appendAudit(ctx, { actorId: actor.userId, action: "company.reinstate", targetKind: "company", targetId: companyId, reason: why });
    await appendCompanyAudit(ctx, { companyId, area: "company", action: "company.reinstated", changes: [{ field: "status", from: "suspended", to: company.statusBeforeSuspension ?? "needs-info" }] });
  },
});

/**
 * (AC1 follow-up) Closes a published job that a company's self-serve closure skipped (it failed to close it three
 * times), through the usual close path: its reveals, shares and invite shares end, as for any close. Only for a closed
 * company's own published job; anything else is `invalid_transition`. The internal reason goes to the audit log only;
 * the company's own log says Truthboard closed the job. Candidates never saw the job meanwhile: authz refuses every
 * candidate read for a closed company (`candidateGate`, `jobOpenForCandidates`, I1's `inviteLive`).
 */
export const closeJobLeftOpen = mutation({
  args: { companyId: v.id("companies"), jobId: v.id("jobs"), reason: v.string() },
  handler: async (ctx, { companyId, jobId, reason }) => {
    const actor = await operatorOnly(ctx, { op: "operator.manageCompany", companyId });
    const why = requireReason(reason);
    const company = (await ctx.db.get(companyId))!;
    const job = await ctx.db.get(jobId);
    if (company.status !== "closed" || !job || job.companyId !== companyId || job.status !== "published") throw new ConvexError("invalid_transition");
    await closePublishedJob(ctx, actor.userId, jobId, "other");
    await appendAudit(ctx, { actorId: actor.userId, action: "company.closure.job_closed", targetKind: "job", targetId: jobId, reason: why });
    await appendCompanyAudit(ctx, { companyId, area: "data", action: "data.closure_job_closed", changes: [{ field: "job", from: "published", to: "closed" }] });
  },
});
