import { query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";
import { readOwnAccessLog } from "../authz/candidateAccount";

/** C4: the candidate's own access log (spec 4): when, what kind, and which company. Self-access, always open. */
export const accessLog = query({
  args: {},
  handler: async (ctx) => {
    const { capability } = await requireCandidate(ctx);
    return readOwnAccessLog(ctx, capability);
  },
});
