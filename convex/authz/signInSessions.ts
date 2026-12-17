import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * (AC1) Ends a recorded employer sign-in session (`signInSessions`, identity-owned). Here in convex/authz because a
 * write by id is only checkable here (scripts/import-boundary.mjs); convex/identity records sessions, authz ends them.
 * A leaf module (generated types only), so identity can use it without a cycle.
 */
export type SessionEndReason = NonNullable<Doc<"signInSessions">["endedReason"]>;

/** Ends a recorded session at once. Already ended: unchanged, and false. */
export async function endSignInSession(ctx: MutationCtx, row: Doc<"signInSessions">, reason: SessionEndReason): Promise<boolean> {
  if (row.endedAt !== undefined) return false;
  await ctx.db.patch(row._id, { endedAt: Date.now(), endedReason: reason });
  return true;
}

/** The session row behind a ready session, or null. */
export async function signInSessionRow(ctx: MutationCtx, id: string): Promise<Doc<"signInSessions"> | null> {
  return await ctx.db.get(id as Id<"signInSessions">);
}
