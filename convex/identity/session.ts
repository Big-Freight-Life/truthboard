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
    await ctx.db.insert("users", { tokenIdentifier: session.tokenIdentifier, role, createdAt: Date.now() });
    return { role };
  },
});
