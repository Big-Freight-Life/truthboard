import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN, type Capability } from "./contract";
import { onlyOwnRows, requireActor, requireCapability } from "./guards";
import { authorize } from "./index";

/**
 * C4 on Z2's `self.notifications`: the signed-in person's notification choices (`notificationPrefs`, a protected
 * table NT1 also reads when it delivers). Rows are keyed by the capability's `userId`, which `authorize` took from the
 * session; nothing here accepts a user id from the caller.
 */
type SelfNotifications = Capability<"self.notifications">;

/** Authorize `self.notifications` in the caller's transaction; a denial is the opaque `forbidden` error. */
export async function requireSelfNotifications(ctx: QueryCtx | MutationCtx): Promise<SelfNotifications> {
  const decision = await authorize(ctx, { op: "self.notifications" });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return decision.capability;
}

async function ownRow(ctx: QueryCtx, capability: SelfNotifications) {
  const rows = await ctx.db.query("notificationPrefs").withIndex("by_user", (q) => q.eq("userId", capability.actor.userId)).collect();
  // Backstop after the indexed query: refuses a capability that is not `self.*` or whose user is not its actor, and
  // keeps only that user's row. Every reader and writer goes through here before it returns or writes anything.
  return onlyOwnRows(capability, rows)[0] ?? null;
}

/** The caller's saved choices, or `null` if they never saved any (for the export). */
export async function readSavedNotificationPrefs(ctx: QueryCtx, capability: SelfNotifications): Promise<NotificationPrefs | null> {
  return (await ownRow(ctx, capability))?.prefs ?? null;
}

/** The caller's choices, or the defaults. */
export async function readOwnNotificationPrefs(ctx: QueryCtx, capability: SelfNotifications): Promise<NotificationPrefs> {
  return (await readSavedNotificationPrefs(ctx, capability)) ?? DEFAULT_NOTIFICATION_PREFS;
}

/** Save the caller's choices: one row per user, updated in place. */
export async function writeOwnNotificationPrefs(ctx: MutationCtx, capability: SelfNotifications, prefs: NotificationPrefs): Promise<void> {
  const checked = requireCapability(capability, "self.notifications", {});
  requireActor(checked);
  const row = await ownRow(ctx, checked);
  if (row) await ctx.db.patch(row._id, { prefs, updatedAt: Date.now() });
  else await ctx.db.insert("notificationPrefs", { userId: checked.actor.userId, prefs, updatedAt: Date.now() });
}
