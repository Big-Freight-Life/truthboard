import { query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { candidateId } = await requireCandidate(ctx);
    return ctx.db.query("excerpts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
  },
});
