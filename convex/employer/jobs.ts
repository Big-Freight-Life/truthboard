import {
  CLOSE_REASONS, EMPLOYMENT_TYPES, JOB_LOCATIONS, MAX_JOB_CITY, MAX_JOB_DESCRIPTION, MAX_JOB_TITLE, MAX_OPENINGS, MAX_OWN_REQUIREMENTS, MAX_REQUIREMENT_EVIDENCE,
  MAX_REQUIREMENT_NAME, MIN_SAMPLES_RANGE, OWN_TOTAL_MAX, PAY_PERIODS, REQUIREMENT_LIBRARY, WORK_MODES, requirementBounds,
} from "@truthboard/core";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { jobRatingsOn, publicRatingStates } from "../authz/aiRatings";
import { requireCompanyJobs, requireJob } from "../authz/employer";
import { closeJob, createJob, jobsHome, publishJob, readJob, reopenJob, saveJobDraft } from "../authz/employerJobs";
import { authorize } from "../authz/index";

/**
 * J2: the recruiter's Jobs list and job editor (prototype jobs.js, requirements.js and the job editor in app.js). Each
 * function authorizes in its own transaction through convex/authz and passes the capability to the reader or writer
 * there; nothing here reads a protected table. Job ids from the browser are checked against the caller's company by
 * `requireJob`; the content is checked by core `checkJobContent` in the writer.
 */
const role = {
  title: v.string(), description: v.string(), location: v.string(), city: v.string(), employmentType: v.string(), workMode: v.string(),
  payMin: v.union(v.number(), v.null()), payMax: v.union(v.number(), v.null()), payPeriod: v.union(v.literal("year"), v.literal("hour")), openings: v.number(),
};
const requirement = v.union(
  v.object({ kind: v.literal("core"), key: v.string(), weight: v.number(), justification: v.optional(v.union(v.string(), v.null())) }),
  v.object({ kind: v.literal("own"), name: v.string(), evidence: v.string(), weight: v.number(), justification: v.optional(v.union(v.string(), v.null())) }),
);
const content = v.object({ ...role, minSamples: v.number(), requirements: v.array(requirement) });

export const home = query({ args: {}, handler: (ctx) => jobsHome(ctx) });

export const get = query({
  args: { jobId: v.string() },
  handler: async (ctx, { jobId: raw }) => {
    const { jobId, capability } = await requireJob(ctx, raw, "draft");
    const publish = await authorize(ctx, { op: "employer.jobs", companyId: capability.companyId!, access: "publish" });
    return readJob(ctx, capability, jobId, publish.allowed);
  },
});

export const create = mutation({
  args: { companyId: v.id("companies"), ...role },
  handler: async (ctx, { companyId, ...input }) => createJob(ctx, await requireCompanyJobs(ctx, companyId, "draft"), input),
});

export const save = mutation({
  args: { jobId: v.string(), content, rebalance: v.optional(v.union(v.literal("spread"), v.literal("scale"))) },
  handler: async (ctx, { jobId: raw, content: input, rebalance }) => {
    const { jobId, capability } = await requireJob(ctx, raw, "draft");
    return saveJobDraft(ctx, capability, jobId, input, rebalance ?? null);
  },
});

export const publish = mutation({
  args: { jobId: v.string() },
  handler: async (ctx, { jobId: raw }) => {
    const { jobId, capability } = await requireJob(ctx, raw, "publish");
    return publishJob(ctx, capability, jobId);
  },
});

export const close = mutation({
  args: { jobId: v.string(), reason: v.union(v.literal("filled"), v.literal("other")) },
  handler: async (ctx, { jobId: raw, reason }) => {
    const { jobId, capability } = await requireJob(ctx, raw, "draft");
    await closeJob(ctx, capability, jobId, reason);
  },
});

export const reopen = mutation({
  args: { jobId: v.string() },
  handler: async (ctx, { jobId: raw }) => {
    const { jobId, capability } = await requireJob(ctx, raw, "draft");
    await reopenJob(ctx, capability, jobId);
  },
});

/** The editor's choices and limits, from core: the page never keeps its own copy of what the server checks. */
export const formOptions = query({
  args: {},
  handler: async (ctx) => {
    // (CP1) Which states have AI ratings on comes from the operator's list, through the public authz reader.
    const ratings = await publicRatingStates(ctx);
    return {
      locations: JOB_LOCATIONS.map(([code, name]) => ({ code, name, ratingsOn: jobRatingsOn(ratings, code) })),
      employmentTypes: [...EMPLOYMENT_TYPES], workModes: [...WORK_MODES], payPeriods: [...PAY_PERIODS], closeReasons: [...CLOSE_REASONS],
      library: REQUIREMENT_LIBRARY.filter((l) => !l.core).map((l) => ({ key: l.key, name: l.name, evidence: l.evidence })),
      limits: {
        title: MAX_JOB_TITLE, description: MAX_JOB_DESCRIPTION, city: MAX_JOB_CITY, openings: MAX_OPENINGS, requirementName: MAX_REQUIREMENT_NAME,
        requirementEvidence: MAX_REQUIREMENT_EVIDENCE, ownMax: MAX_OWN_REQUIREMENTS, ownTotal: OWN_TOTAL_MAX, minSamples: [...MIN_SAMPLES_RANGE],
        core: [...requirementBounds("core")], own: [...requirementBounds("own")],
      },
    };
  },
});
