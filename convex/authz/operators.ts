import { ConvexError, v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { appendAudit } from "./logs";

/**
 * Operators exist only through these internal mutations. They are not part of the public API, so no browser
 * session can call them; they run with the deployment's admin credentials (`npx convex run`), which Codex
 * never holds. Each change writes its audit entry in the same transaction.
 */
const args = { tokenIdentifier: v.string(), reason: v.string() };

function requireReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) throw new ConvexError("reason_required");
  return trimmed;
}

export const grant = internalMutation({
  args,
  handler: async (ctx, { tokenIdentifier, reason }) => {
    const why = requireReason(reason);
    const user = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier)).unique();
    if (!user) throw new ConvexError("user_not_found");
    if (user.role === "operator") throw new ConvexError("already_operator");
    // Operators never read candidate data, so a person who holds any cannot become one.
    const candidateData = await ctx.db.query("candidateSettings").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (user.role === "candidate" || candidateData) throw new ConvexError("has_candidate_data");
    const memberships = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", user._id)).collect();
    if (memberships.some((m) => m.status === "active")) throw new ConvexError("has_company_membership");
    await ctx.db.patch(user._id, { role: "operator" });
    await appendAudit(ctx, { actorId: "system", action: "operator.grant", targetKind: "user", targetId: user._id, reason: why });
  },
});

export const revoke = internalMutation({
  args,
  handler: async (ctx, { tokenIdentifier, reason }) => {
    const why = requireReason(reason);
    const user = await ctx.db.query("users").withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier)).unique();
    if (!user) throw new ConvexError("user_not_found");
    if (user.role !== "operator") throw new ConvexError("not_operator");
    await ctx.db.patch(user._id, { role: "recruiter" });
    await appendAudit(ctx, { actorId: "system", action: "operator.revoke", targetKind: "user", targetId: user._id, reason: why });
  },
});
