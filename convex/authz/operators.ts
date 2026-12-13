import { ConvexError, v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import { identityProviderValidator, type IdentityProviderName } from "../identity/adapter";
import { findLink } from "../identity/resolveSession";
import { appendAudit } from "./logs";

/**
 * Operators exist only through these internal mutations. They are not part of the public API, so no browser
 * session can call them; they run with the deployment's admin credentials (`npx convex run`), which Codex
 * never holds. Each change writes its audit entry in the same transaction.
 */
const args = { provider: identityProviderValidator, subject: v.string(), reason: v.string() };

type Target = { provider: IdentityProviderName; subject: string };

/**
 * The user linked to a sign-in identity (ID1), found by provider and subject exactly as the session finds it, so the
 * issuer's spelling never matters. Two links for one person fail closed (`unique` throws).
 */
async function userFor(ctx: MutationCtx, { provider, subject }: Target) {
  const link = await findLink(ctx, provider, subject);
  return link ? await ctx.db.get(link.userId) : null;
}

/** Whether the person's identity provider reported them deleted. Blocks grants only: revoking must always work. */
async function isDeleted(ctx: MutationCtx, { provider, subject }: Target) {
  const deleted = await ctx.db
    .query("webhookEvents")
    .withIndex("by_provider_type_subject", (q) => q.eq("provider", provider).eq("type", "user.deleted").eq("subject", subject))
    .first();
  return deleted !== null;
}

function requireReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) throw new ConvexError("reason_required");
  return trimmed;
}

export const grant = internalMutation({
  args,
  handler: async (ctx, { provider, subject, reason }) => {
    const why = requireReason(reason);
    const user = await userFor(ctx, { provider, subject });
    if (!user) throw new ConvexError("user_not_found");
    // A person their identity provider reported deleted can never be granted anything.
    if (await isDeleted(ctx, { provider, subject })) throw new ConvexError("identity_deleted");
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
  handler: async (ctx, { provider, subject, reason }) => {
    const why = requireReason(reason);
    // No deleted-subject check here: a deleted person's operator role must still be removable.
    const user = await userFor(ctx, { provider, subject });
    if (!user) throw new ConvexError("user_not_found");
    if (user.role !== "operator") throw new ConvexError("not_operator");
    await ctx.db.patch(user._id, { role: "recruiter" });
    await appendAudit(ctx, { actorId: "system", action: "operator.revoke", targetKind: "user", targetId: user._id, reason: why });
  },
});
