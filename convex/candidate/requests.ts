import { MAX_OPEN_REQUESTS, requestProblem, visibleText } from "@truthboard/core";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";

/**
 * C4: a candidate asks for a person to review a decision or for a correction, optionally about one of their own
 * receipts. Requests wait as `open`; routing to the employer or operator is RQ1's.
 */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { candidateId } = await requireCandidate(ctx);
    const rows = await ctx.db.query("candidateRequests").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).order("desc").collect();
    return rows.map((row) => ({ id: row._id, type: row.type, receiptId: row.receiptId ?? null, detail: row.detail, status: row.status, createdAt: row.createdAt }));
  },
});

export const create = mutation({
  args: { type: v.union(v.literal("review"), v.literal("correct")), receiptId: v.optional(v.id("receipts")), detail: v.string() },
  handler: async (ctx, { type, receiptId, detail }) => {
    const { candidateId } = await requireCandidate(ctx);
    const problem = requestProblem(detail);
    if (problem) throw new ConvexError(problem);
    const open = (await ctx.db.query("candidateRequests").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect()).filter((row) => row.status === "open");
    if (open.length >= MAX_OPEN_REQUESTS) throw new ConvexError("request_limit");
    if (receiptId) {
      const receipt = await ctx.db.get(receiptId);
      if (!receipt || receipt.candidateId !== candidateId) throw new ConvexError("not_found");
    }
    const id = await ctx.db.insert("candidateRequests", { candidateId, type, ...(receiptId ? { receiptId } : {}), detail: visibleText(detail), status: "open", createdAt: Date.now() });
    return { id };
  },
});
