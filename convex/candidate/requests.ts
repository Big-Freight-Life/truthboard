import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";
import { createOwnRequest, readOwnRequests } from "../authz/candidateAccount";

/**
 * C4: a candidate asks for a person to review a decision or for a correction, optionally about one of their own
 * receipts. `candidateRequests` is protected (Z2), so the rows are read and written in convex/authz/candidateAccount.ts.
 */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { capability } = await requireCandidate(ctx);
    return readOwnRequests(ctx, capability);
  },
});

export const create = mutation({
  args: { type: v.union(v.literal("review"), v.literal("correct")), receiptId: v.optional(v.id("receipts")), detail: v.string() },
  handler: async (ctx, { type, receiptId, detail }) => {
    const { capability } = await requireCandidate(ctx);
    return createOwnRequest(ctx, capability, { type, ...(receiptId ? { receiptId } : {}), detail });
  },
});
