import { v } from "convex/values";
import { internalQuery } from "../_generated/server";

/** Plain queries for the proposer actions; they live apart from propose.ts because a Node file may contain only actions. */
export const getProposalInput = internalQuery({
  args: { candidateId: v.id("users"), sourceId: v.id("sources") },
  handler: async (ctx, { candidateId, sourceId }) => {
    const source = await ctx.db.get(sourceId);
    if (!source || source.candidateId !== candidateId || source.status !== "ingested" || (source.kind !== "link" && source.kind !== "document")) return null;
    const excerpts = await ctx.db.query("excerpts").withIndex("by_source", (q) => q.eq("sourceId", sourceId)).collect();
    const owned = excerpts.filter((excerpt) => excerpt.candidateId === candidateId);
    return { excerpts: owned.map(({ _id, text }) => ({ id: _id, text })) };
  },
});

export const getSuggestedForSource = internalQuery({
  args: { candidateId: v.id("users"), sourceId: v.id("sources") },
  handler: async (ctx, { candidateId, sourceId }) => {
    const rows = await ctx.db.query("receipts").withIndex("by_source", (q) => q.eq("sourceId", sourceId)).collect();
    return rows.filter((row) => row.candidateId === candidateId && row.state === "suggested").map((row) => row._id);
  },
});

