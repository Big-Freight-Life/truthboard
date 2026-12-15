import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { publicRatingStates, readAiPause, readRatingStates, recordBiasAudit, setStateRatings } from "../authz/aiRatings";

/**
 * CP1: the AI ratings switch. Each function hands the request to convex/authz, which authorizes it, reads or writes the
 * protected tables and audits the change in the same transaction. Nothing here reads a protected table. The operator
 * reads are mutations only because they are audited.
 */

/** Public: which states have AI ratings on, and whether an audit pause is in force. */
export const states = query({ args: {}, handler: (ctx) => publicRatingStates(ctx) });

/** Operator: the states list (state, on, who changed it and when). Audited. */
export const readStates = mutation({ args: {}, handler: (ctx) => readRatingStates(ctx) });

/** Operator: the audit pause and the last bias audit recorded. Audited. */
export const readPause = mutation({ args: {}, handler: (ctx) => readAiPause(ctx) });

/** Operator: turn AI ratings on (a note is required) or off in one state. Audited. */
export const setState = mutation({
  args: { state: v.string(), on: v.boolean(), note: v.optional(v.string()) },
  handler: (ctx, input) => setStateRatings(ctx, input),
});

/** Operator: record a new bias audit (who audited, the audit date). The only way to lift the pause. Audited. */
export const recordAudit = mutation({
  args: { auditor: v.string(), auditedOn: v.string() },
  handler: (ctx, input) => recordBiasAudit(ctx, input),
});
