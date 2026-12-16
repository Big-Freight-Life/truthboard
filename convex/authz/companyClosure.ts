import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { appendCompanyAudit } from "./companyAudit";
import { closePublishedJob } from "./employerJobs";
import { appendAudit } from "./logs";

/**
 * AC1: the run of a company's self-serve closure, one step at a time (the JOB1 job `company.closure`, hourly). Takes the
 * closure already running, or else the first scheduled one that is due as of the run, closes its published jobs one at
 * a time through the usual close path (`closePublishedJob`: every reveal, share and invite share for the job ends, the rest in scheduled steps), and,
 * once no published job is left, marks the closure and the company closed in the same transaction, so nothing can be
 * published in between. A closed company is read-locked: `authorize` refuses its members every company operation.
 *
 * A cancelled closure is never due, and a closed one never runs again. TODO(S6): move the company's hiring records to
 * the restricted archive. TODO(NT1): the usual close notice to candidates for each job, and a notice to the company's
 * Admins.
 */

/** The `company.closure` job's step budget per run (its registration in jobs.ts uses this). */
export const CLOSURE_MAX_STEPS = 100;
/** Runs that may stop on one job before it is skipped. */
export const CLOSURE_JOB_TRIES = 3;

/**
 * One step. The first step of a due closure marks it `running` (it can't be cancelled from then on). Then each job
 * takes two steps: one marks it (`closing`), the next closes it. A step that throws rolls back with everything it did,
 * so a failure can only be seen afterwards: a mark left by an earlier run means that run stopped before the close went
 * through. That counts as a failed try, unless the mark was that run's last step (its budget ran out). After
 * `CLOSURE_JOB_TRIES` the job is skipped and logged, so one job that can't close never stalls every other closure.
 */
export async function closureStep(ctx: MutationCtx, asOf: number, step: number): Promise<{ changed: number; more: boolean }> {
  const due =
    (await ctx.db.query("companyClosures").withIndex("by_status", (q) => q.eq("status", "running")).first()) ??
    (await ctx.db.query("companyClosures").withIndex("by_status", (q) => q.eq("status", "scheduled").lte("effectiveAt", asOf)).first());
  if (!due) return { changed: 0, more: false };
  const company = await ctx.db.get(due.companyId);
  if (!company || company.status === "closed") {
    // Nothing left to close: settle the record so it isn't due again.
    await ctx.db.patch(due._id, { status: "closed", closedAt: Date.now(), jobsClosed: due.jobsClosed ?? 0, closing: undefined });
    return { changed: 1, more: true };
  }
  if (due.status === "scheduled") {
    await ctx.db.patch(due._id, { status: "running", startedAt: Date.now() });
    await appendCompanyAudit(ctx, { companyId: company._id, area: "data", action: "data.closure_started", changes: [{ field: "closure", from: "scheduled", to: "running" }] });
    return { changed: 1, more: true };
  }
  const skipped = due.skippedJobs ?? [];
  const marked = due.closing;
  if (marked && marked.runAt === asOf) {
    // Marked earlier in this run: close it now.
    const job = await ctx.db.get(marked.jobId);
    const closes = job?.status === "published";
    if (closes) await closePublishedJob(ctx, "system", marked.jobId, "other");
    await ctx.db.patch(due._id, { closing: undefined, jobsClosed: (due.jobsClosed ?? 0) + (closes ? 1 : 0) });
    return { changed: 1, more: true };
  }
  if (marked) {
    const tries = marked.tries + (marked.step < CLOSURE_MAX_STEPS - 1 ? 1 : 0);
    if (tries >= CLOSURE_JOB_TRIES) {
      await ctx.db.patch(due._id, { closing: undefined, skippedJobs: [...skipped, marked.jobId] });
      await appendCompanyAudit(ctx, { companyId: company._id, area: "data", action: "data.closure_job_skipped", changes: [{ field: "job", from: "published", to: "skipped" }] });
      return { changed: 1, more: true };
    }
    await ctx.db.patch(due._id, { closing: { jobId: marked.jobId, runAt: asOf, step, tries } });
    return { changed: 1, more: true };
  }
  const page = await ctx.db
    .query("jobs")
    .withIndex("by_company_status", (q) => q.eq("companyId", company._id).eq("status", "published"))
    .take(skipped.length + 1);
  const next = page.find((job) => !skipped.includes(job._id));
  if (next) {
    await ctx.db.patch(due._id, { closing: { jobId: next._id, runAt: asOf, step, tries: 0 } });
    return { changed: 1, more: true };
  }
  await finish(ctx, due, company);
  return { changed: 1, more: true };
}

async function finish(ctx: MutationCtx, closure: Doc<"companyClosures">, company: Doc<"companies">): Promise<void> {
  const now = Date.now();
  const jobsClosed = closure.jobsClosed ?? 0;
  // A skipped job is still published on a closed company: the operator closes it by hand (it's in the audit log).
  const skipped = closure.skippedJobs?.length ?? 0;
  await ctx.db.patch(closure._id, { status: "closed", closedAt: now, jobsClosed, statusBefore: company.status });
  await ctx.db.patch(company._id, { status: "closed" });
  await appendCompanyAudit(ctx, {
    companyId: company._id,
    area: "data",
    action: "data.closure_ran",
    changes: [
      { field: "status", from: company.status, to: "closed" },
      { field: "jobsClosed", from: "0", to: String(jobsClosed) },
      ...(skipped > 0 ? [{ field: "jobsSkipped", from: "0", to: String(skipped) }] : []),
    ],
  });
  const note = skipped > 0 ? `; ${skipped} published jobs skipped after failing to close, for the operator to close` : "";
  await appendAudit(ctx, { actorId: "system", action: "company.closed", targetKind: "company", targetId: company._id, reason: `self-serve closure; ${jobsClosed} published jobs closed${note}` });
}
