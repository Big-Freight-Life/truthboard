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
