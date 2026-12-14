import { DEFAULT_NOTIFICATION_PREFS } from "@truthboard/core";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";

/** C4: the candidate's notification choices. NT1 reads them when it delivers; always-sent notices ignore them. */
const channels = v.object({ app: v.boolean(), email: v.boolean() });
const prefs = v.object({ updates: channels, replies: channels, policy: channels, invites: channels });

export const get = query({
  args: {},
  handler: async (ctx) => {
    const { candidateId } = await requireCandidate(ctx);
    const row = await ctx.db.query("notificationPrefs").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).unique();
    return row?.prefs ?? DEFAULT_NOTIFICATION_PREFS;
  },
});

export const save = mutation({
  args: { prefs },
  handler: async (ctx, { prefs }) => {
    const { candidateId } = await requireCandidate(ctx);
    const row = await ctx.db.query("notificationPrefs").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).unique();
    if (row) await ctx.db.patch(row._id, { prefs, updatedAt: Date.now() });
    else await ctx.db.insert("notificationPrefs", { candidateId, prefs, updatedAt: Date.now() });
  },
});
