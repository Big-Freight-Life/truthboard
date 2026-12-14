import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";
import { blockCompany as block, blockName as blockByName, readOwnBlocks, unblockCompany as unblock, unblockName as unblockByName } from "../authz/candidateAccount";

/**
 * C4 company blocks. A company is named by id only if it is in the candidate's access log; any other company is
 * blocked by typed name, which answers the same whether or not a company has that name (see `authz/candidateAccount`).
 * Ids arrive as strings: the candidate domain never names employer tables.
 */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { capability } = await requireCandidate(ctx);
    return readOwnBlocks(ctx, capability);
  },
});

export const blockCompany = mutation({
  args: { companyId: v.string() },
  handler: async (ctx, { companyId }) => {
    const { capability } = await requireCandidate(ctx);
    await block(ctx, capability, companyId);
  },
});

export const unblockCompany = mutation({
  args: { companyId: v.string() },
  handler: async (ctx, { companyId }) => {
    const { capability } = await requireCandidate(ctx);
    await unblock(ctx, capability, companyId);
  },
});

export const blockName = mutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const { capability } = await requireCandidate(ctx);
    return blockByName(ctx, capability, name);
  },
});

export const unblockName = mutation({
  args: { nameKey: v.string() },
  handler: async (ctx, { nameKey }) => {
    const { capability } = await requireCandidate(ctx);
    await unblockByName(ctx, capability, nameKey);
  },
});
