import { ConvexError, v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { resolveSession } from "./resolveSession";

/** What the browser may know about itself. Never returns the token identifier or user id. */
export const current = query({
  args: {},
  handler: async (ctx) => {
    const session = await resolveSession(ctx);
    if (session.state === "ready") return { state: "ready" as const, role: session.role, sessionType: session.sessionType };
    if (session.state === "needs-role") return { state: "needs-role" as const };
    if (session.state === "needs-session") return { state: "needs-session" as const };
    return { state: "anonymous" as const };
  },
});

/**
 * (AC1) Records this employer sign-in session, the first time Truthboard sees it: the web server calls it when the
 * workspace gate says the session is unrecorded. `device` is shown in Your account; only a label from the known list is
 * kept. Idempotent for a session already recorded; refuses an ended one.
 */
export const begin = mutation({
  args: { device: v.string() },
  handler: async () => {
    throw new Error("not implemented");
  },
});

/** (AC1) Ends this sign-in session in Truthboard at once, then at the provider. Harmless when signed out already. */
export const signOut = mutation({
  args: {},
  handler: async () => {
    throw new Error("not implemented");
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
    if (session.state === "ready" || session.state === "needs-session") throw new ConvexError("role_already_set");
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
