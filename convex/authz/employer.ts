import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN, type Capability } from "./contract";
import { authorize } from "./index";

/**
 * (J1) Guards for the employer domain (convex/employer): authorize in the caller's transaction and return the
 * capability, or throw the opaque `forbidden` error. The reason never reaches the browser.
 */
export async function requireCompanySetup(ctx: QueryCtx | MutationCtx): Promise<Capability<"employer.companySetup">> {
  const decision = await authorize(ctx, { op: "employer.companySetup" });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return decision.capability;
}

export async function requireCompanyAdmin(ctx: QueryCtx | MutationCtx, companyId: Id<"companies">): Promise<Capability<"employer.companySettings">> {
  const decision = await authorize(ctx, { op: "employer.companySettings", companyId });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return decision.capability;
}

/**
 * (J2) The company's jobs: an `employer.jobs` capability for one company, or the opaque `forbidden` error.
 */
export async function requireCompanyJobs<A extends "draft" | "publish">(ctx: QueryCtx | MutationCtx, companyId: Id<"companies">, access: A) {
  const decision = await authorize(ctx, { op: "employer.jobs", companyId, access });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return decision.capability;
}

/**
 * (J2) One job's company, then its `employer.jobs` capability. A job id that doesn't parse, doesn't exist or belongs to
 * a company the caller can't act for is refused the same way, so the API is not an oracle for which jobs exist.
 */
export async function requireJob<A extends "draft" | "publish">(ctx: QueryCtx | MutationCtx, rawJobId: string, access: A) {
  const jobId = ctx.db.normalizeId("jobs", rawJobId);
  const job = jobId ? await ctx.db.get(jobId) : null;
  if (!jobId || !job) throw new ConvexError(FORBIDDEN);
  return { jobId, capability: await requireCompanyJobs(ctx, job.companyId, access) };
}

/** (Q1) The company's job requests: an `employer.jobRequest` capability for one company, or the opaque `forbidden` error. */
export async function requireCompanyRequests<A extends "write" | "read" | "decide">(ctx: QueryCtx | MutationCtx, companyId: Id<"companies">, access: A) {
  const decision = await authorize(ctx, { op: "employer.jobRequest", companyId, access });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return decision.capability;
}

/**
 * (Q1) One request's company, then its `employer.jobRequest` capability. A request id that doesn't parse, doesn't
 * exist or belongs to a company the caller can't act for is refused the same way. Which request of the company the
 * caller may see or change is then decided by the reader or writer (convex/authz/jobRequests.ts).
 */
export async function requireRequest<A extends "write" | "read" | "decide">(ctx: QueryCtx | MutationCtx, rawRequestId: string, access: A) {
  const requestId = ctx.db.normalizeId("jobRequests", rawRequestId);
  const row = requestId ? await ctx.db.get(requestId) : null;
  if (!requestId || !row) throw new ConvexError(FORBIDDEN);
  return { requestId, capability: await requireCompanyRequests(ctx, row.companyId, access) };
}

/**
 * (I1) One job's invite: an `employer.inviteTallies` capability for the job (`job` for its links, counts and applicant
 * emails; `ownReferral` for the caller's own referral link), or the opaque `forbidden` error. A job id that doesn't
 * parse or doesn't exist is refused the same way.
 */
export async function requireInviteTallies<V extends "job" | "ownReferral">(ctx: QueryCtx | MutationCtx, rawJobId: string, view: V) {
  const jobId = ctx.db.normalizeId("jobs", rawJobId);
  if (!jobId) throw new ConvexError(FORBIDDEN);
  const decision = await authorize(ctx, { op: "employer.inviteTallies", jobId, view });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return decision.capability;
}
