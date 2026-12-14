import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireCandidate } from "../authz/candidate";
import { readOwnNotificationPrefs, requireSelfNotifications, writeOwnNotificationPrefs } from "../authz/notificationPrefs";

/** C4: the candidate's notification choices, through `self.notifications` (convex/authz/notificationPrefs.ts). */
const channels = v.object({ app: v.boolean(), email: v.boolean() });
const prefs = v.object({ updates: channels, replies: channels, policy: channels, invites: channels });

export const get = query({
  args: {},
  handler: async (ctx) => {
    await requireCandidate(ctx);
    return readOwnNotificationPrefs(ctx, await requireSelfNotifications(ctx));
  },
});

export const save = mutation({
  args: { prefs },
  handler: async (ctx, { prefs }) => {
    await requireCandidate(ctx);
    await writeOwnNotificationPrefs(ctx, await requireSelfNotifications(ctx), prefs);
  },
});
