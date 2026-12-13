import { ConvexError, v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import { appendAudit } from "./logs";

/**
 * Operators exist only through these internal mutations. They are not part of the public API, so no browser
 * session can call them; they run with the deployment's admin credentials (`npx convex run`), which Codex
 * never holds. Each change writes its audit entry in the same transaction.
 */
const args = { tokenIdentifier: v.string(), reason: v.string() };

/** The user linked to a sign-in identity (ID1). Two links for one token fail closed (`unique` throws). */
async function userByToken(ctx: MutationCtx, tokenIdentifier: string) {
  const link = await ctx.db.query("identities").withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier)).unique();
  if (!link) return null;
  // A person their identity provider reported deleted can never be granted anything.
  const deleted = await ctx.db
    .query("webhookEvents")
    .withIndex("by_provider_type_subject", (q) => q.eq("provider", link.provider).eq("type", "user.deleted").eq("subject", link.subject))
    .first();
  if (deleted) throw new ConvexError("identity_deleted");
  return await ctx.db.get(link.userId);
}

function requireReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) throw new ConvexError("reason_required");
  return trimmed;
}

export const grant = internalMutation({
  args,
  handler: async (ctx, { tokenIdentifier, reason }) => {
    const why = requireReason(reason);
    const user = await userByToken(ctx, tokenIdentifier);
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
    const user = await userByToken(ctx, tokenIdentifier);
    if (!user) throw new ConvexError("user_not_found");
    if (user.role !== "operator") throw new ConvexError("not_operator");
    await ctx.db.patch(user._id, { role: "recruiter" });
    await appendAudit(ctx, { actorId: "system", action: "operator.revoke", targetKind: "user", targetId: user._id, reason: why });
  },
});
