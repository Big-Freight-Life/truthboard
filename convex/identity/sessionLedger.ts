import { cleanDeviceLabel } from "@truthboard/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { IdentityProviderName, SessionClaims } from "./adapter";
import { identityAdapterFor } from "./adapterFor";

/**
 * (AC1) Truthboard's record of employer sign-in sessions (`signInSessions`). Only this module and convex/authz write it.
 * The session id and start come from a token Convex verified, through the provider's adapter; never from input.
 */
export function sessionClaimsFor(provider: IdentityProviderName, claims: Record<string, unknown>): SessionClaims | null {
  try {
    return identityAdapterFor(provider, process.env).sessions.fromClaims(claims);
  } catch {
    // No adapter for this provider here (the real one arrives in F1): no session can be read, so none is trusted.
    return null;
  }
}

/** Records a session the first time Truthboard sees it. Its start is never later than now. */
export async function recordSignInSession(
  ctx: MutationCtx,
  input: { provider: IdentityProviderName; userId: Id<"users">; claims: SessionClaims; device: unknown },
): Promise<Id<"signInSessions">> {
  const now = Date.now();
  return await ctx.db.insert("signInSessions", {
    provider: input.provider,
    sessionId: input.claims.sessionId,
    userId: input.userId,
    startedAt: Math.min(input.claims.startedAtMs, now),
    device: cleanDeviceLabel(input.device),
    createdAt: now,
  });
}

export type SessionEndReason = NonNullable<Doc<"signInSessions">["endedReason"]>;

/** Ends a recorded session at once. Already ended: unchanged. */
export async function endSignInSession(ctx: MutationCtx, row: Doc<"signInSessions">, reason: SessionEndReason): Promise<boolean> {
  if (row.endedAt !== undefined) return false;
  await ctx.db.patch(row._id, { endedAt: Date.now(), endedReason: reason });
  return true;
}
