import { JOB_LOCATIONS, MAX_JOB_CITY, MAX_JOB_TITLE, MAX_OPENINGS, MAX_OWN_REQUIREMENTS, MAX_REQUIREMENT_EVIDENCE, MAX_REQUIREMENT_NAME, PAY_PERIODS, CORE_REQUIREMENTS, REQUEST_NOTE_MAX, REQUEST_REASON_MAX } from "@truthboard/core";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { jobRatingsOn, publicRatingStates } from "../authz/aiRatings";
import { requireCompanyJobs, requireCompanyRequests, requireRequest } from "../authz/employer";
import { approveRequest, createRequest, decideWithNote, readRequest, requestsHome, restartRequest, saveRequest, submitRequest, withdrawRequest } from "../authz/jobRequests";

/**
 * Q1: job requests (prototype requisitions.js). Each function authorizes in its own transaction through convex/authz
 * and passes the capability to the reader or writer there; nothing here reads a protected table. Request ids from the
 * browser are checked against the caller's company by `requireRequest`; which request the caller may see or change,
 * and every field rule, is decided in convex/authz/jobRequests.ts.
 */
const fields = v.object({
  title: v.string(), reason: v.string(), headcount: v.union(v.number(), v.null()), start: v.string(), location: v.string(), city: v.string(),
  payMin: v.union(v.number(), v.null()), payMax: v.union(v.number(), v.null()), payPeriod: v.union(v.literal("year"), v.literal("hour")),
  suggestions: v.array(v.object({ name: v.string(), evidence: v.string() })),
});

export const home = query({ args: {}, handler: (ctx) => requestsHome(ctx) });

export const get = query({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId: raw }) => {
    const { requestId, capability } = await requireRequest(ctx, raw, "read");
    return readRequest(ctx, capability, requestId);
  },
});

export const create = mutation({
  args: { companyId: v.id("companies"), title: v.string() },
  handler: async (ctx, { companyId, title }) => createRequest(ctx, await requireCompanyRequests(ctx, companyId, "write"), title),
});

export const save = mutation({
  args: { requestId: v.string(), fields },
  handler: async (ctx, { requestId: raw, fields: input }) => {
    const { requestId, capability } = await requireRequest(ctx, raw, "write");
    return saveRequest(ctx, capability, requestId, input);
  },
});

export const submit = mutation({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId: raw }) => {
    const { requestId, capability } = await requireRequest(ctx, raw, "write");
    return submitRequest(ctx, capability, requestId);
  },
});

export const withdraw = mutation({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId: raw }) => {
    const { requestId, capability } = await requireRequest(ctx, raw, "write");
    await withdrawRequest(ctx, capability, requestId);
  },
});

export const startAgain = mutation({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId: raw }) => {
    const { requestId, capability } = await requireRequest(ctx, raw, "write");
    return restartRequest(ctx, capability, requestId);
  },
});

export const approve = mutation({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId: raw }) => {
    const { requestId, capability } = await requireRequest(ctx, raw, "decide");
    const jobs = await requireCompanyJobs(ctx, capability.companyId!, "draft");
    return approveRequest(ctx, capability, jobs, requestId);
  },
});

export const decide = mutation({
  args: { requestId: v.string(), choice: v.union(v.literal("changes"), v.literal("decline")), note: v.string() },
  handler: async (ctx, { requestId: raw, choice, note }) => {
    const { requestId, capability } = await requireRequest(ctx, raw, "decide");
    return decideWithNote(ctx, capability, requestId, choice, note);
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
      payPeriods: [...PAY_PERIODS],
      core: CORE_REQUIREMENTS.map((c) => ({ name: c.name, evidence: c.evidence })),
      limits: {
        title: MAX_JOB_TITLE, reason: REQUEST_REASON_MAX, note: REQUEST_NOTE_MAX, city: MAX_JOB_CITY, headcount: MAX_OPENINGS, suggestions: MAX_OWN_REQUIREMENTS,
        suggestionName: MAX_REQUIREMENT_NAME, suggestionEvidence: MAX_REQUIREMENT_EVIDENCE,
      },
    };
  },
});
