import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalAction, mutation, query } from "../_generated/server";
import { identityProviderValidator } from "./adapter";
import { identityAdapterFor } from "./adapterFor";
import { endSignInSession, signInSessionRow } from "../authz/signInSessions";
import { recordSignInSession, sessionClaimsFor } from "./sessionLedger";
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
  handler: async (ctx, { device }) => {
    const session = await resolveSession(ctx);
    if (session.state === "ready" && session.role === "recruiter") return null;
    if (session.state === "ready") throw new ConvexError("not_an_employer_session");
    if (session.state !== "needs-session") throw new ConvexError("not_authenticated");
    await recordSignInSession(ctx, {
      provider: session.provider,
      userId: session.userId as Id<"users">,
      claims: { sessionId: session.sessionId, startedAtMs: session.startedAtMs },
      device,
    });
    return null;
  },
});

/** (AC1) Ends this sign-in session in Truthboard at once, then at the provider. Harmless when signed out already. */
export const signOut = mutation({
  args: {},
  handler: async (ctx) => {
    const session = await resolveSession(ctx);
    if (session.state !== "ready" || !session.signInSessionId) return null;
    const row = await signInSessionRow(ctx, session.signInSessionId);
    const identity = await ctx.auth.getUserIdentity();
    if (row && identity && (await endSignInSession(ctx, row, "signed_out"))) {
      await ctx.scheduler.runAfter(0, internal.identity.session.revokeAtProvider, { provider: row.provider, subject: identity.subject, sessionId: row.sessionId });
    }
    return null;
  },
});

/**
 * (AC1) Ends a session at the provider, after Truthboard has already ended it in its own record (which is what refuses
 * the session's requests). Internal: called after a sign-out, never from the browser.
 */
export const revokeAtProvider = internalAction({
  args: { provider: identityProviderValidator, subject: v.string(), sessionId: v.string() },
  handler: async (_ctx, { provider, subject, sessionId }) => {
    await identityAdapterFor(provider, process.env).sessions.revoke({ subject, sessionId });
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
    // (AC1) An employer account's first session is recorded with the choice, so the account is ready at once.
    if (role === "recruiter") {
      const identity = await ctx.auth.getUserIdentity();
      const claims = identity ? sessionClaimsFor(session.provider, identity as unknown as Record<string, unknown>) : null;
      if (claims) await recordSignInSession(ctx, { provider: session.provider, userId, claims, device: null });
    }
    return { role };
  },
});
