import { ConvexError, v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { resolveSession } from "./resolveSession";

/** What the browser may know about itself. Never returns the token identifier or user id. */
export const current = query({
  args: {},
  handler: async (ctx) => {
    const session = await resolveSession(ctx);
    if (session.state === "ready") return { state: "ready" as const, role: session.role, sessionType: session.sessionType };
    return { state: session.state === "needs-role" ? ("needs-role" as const) : ("anonymous" as const) };
  },
});

/**
 * One-time role choice for a new signed-in user. Operator is deliberately not an accepted value:
 * operators are created only by an audited database action (added with the audit log in S3).
 */
export const chooseRole = mutation({
  args: { role: v.union(v.literal("candidate"), v.literal("recruiter")) },
  handler: async (ctx, { role }) => {
    const session = await resolveSession(ctx);
    if (session.state === "anonymous") throw new ConvexError("not_authenticated");
    if (session.state === "ready") throw new ConvexError("role_already_set");
    // needs-role means resolveSession found no link for this provider and subject (any issuer spelling), and this
    // transaction read that index range, so a concurrent choice conflicts and retries into role_already_set.
    const now = Date.now();
    const userId = await ctx.db.insert("users", { role, createdAt: now });
    // The link is written in the same transaction as the user, from the verified session only.
    await ctx.db.insert("identities", {
      provider: session.provider,
      subject: session.subject,
      tokenIdentifier: session.tokenIdentifier,
      userId,
      createdAt: now,
    });
    return { role };
  },
});
