import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { appendCompanyAudit } from "./companyAudit";
import { closePublishedJob } from "./employerJobs";
import { appendAudit } from "./logs";

/**
 * AC1: the run of a company's self-serve closure, one step at a time (the JOB1 job `company.closure`, hourly). Takes the
 * first scheduled closure that is due as of the run, closes its published jobs a page per step through the usual close
 * path (`closePublishedJob`: every reveal, share and invite share for the job ends, the rest in scheduled steps), and,
 * once no published job is left, marks the closure and the company closed in the same transaction, so nothing can be
 * published in between. A closed company is read-locked: `authorize` refuses its members every company operation.
 *
 * A cancelled closure is never due, and a closed one never runs again. TODO(S6): move the company's hiring records to
 * the restricted archive. TODO(NT1): the usual close notice to candidates for each job, and a notice to the company's
 * Admins.
 */

/** Published jobs closed per step (each close ends up to a page of reveals and shares itself). */
export const CLOSURE_JOBS_PER_STEP = 10;

export async function closureStep(ctx: MutationCtx, asOf: number): Promise<{ changed: number; more: boolean }> {
  const due = await ctx.db
    .query("companyClosures")
    .withIndex("by_status", (q) => q.eq("status", "scheduled").lte("effectiveAt", asOf))
    .first();
  if (!due) return { changed: 0, more: false };
  const company = await ctx.db.get(due.companyId);
  if (!company || company.status === "closed") {
    // Nothing left to close: settle the record so it isn't due again.
    await ctx.db.patch(due._id, { status: "closed", closedAt: Date.now(), jobsClosed: due.jobsClosed ?? 0 });
    return { changed: 1, more: true };
  }
  const page = await ctx.db
    .query("jobs")
    .withIndex("by_company_status", (q) => q.eq("companyId", company._id).eq("status", "published"))
    .take(CLOSURE_JOBS_PER_STEP);
  if (page.length > 0) {
    for (const job of page) await closePublishedJob(ctx, "system", job._id, "other");
    await ctx.db.patch(due._id, { jobsClosed: (due.jobsClosed ?? 0) + page.length });
    return { changed: page.length, more: true };
  }
  await finish(ctx, due, company);
  return { changed: 1, more: true };
}

async function finish(ctx: MutationCtx, closure: Doc<"companyClosures">, company: Doc<"companies">): Promise<void> {
  const now = Date.now();
  const jobsClosed = closure.jobsClosed ?? 0;
  await ctx.db.patch(closure._id, { status: "closed", closedAt: now, jobsClosed });
  await ctx.db.patch(company._id, { status: "closed" });
  await appendCompanyAudit(ctx, {
    companyId: company._id,
    area: "data",
    action: "data.closure_ran",
    changes: [
      { field: "status", from: company.status, to: "closed" },
      { field: "jobsClosed", from: "0", to: String(jobsClosed) },
    ],
  });
  await appendAudit(ctx, { actorId: "system", action: "company.closed", targetKind: "company", targetId: company._id, reason: `self-serve closure; ${jobsClosed} published jobs closed` });
}
