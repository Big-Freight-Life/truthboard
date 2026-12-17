import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { IdentityProviderName } from "./adapter";
import { providerForIssuer } from "./authProviders";
import { sessionClaimsFor } from "./sessionLedger";

export type Role = "candidate" | "recruiter" | "operator";
export type SessionType = "candidate-web" | "recruiter-web" | "operator-web";

export type Session =
  | { state: "anonymous" }
  | { state: "needs-role"; provider: IdentityProviderName; subject: string; tokenIdentifier: string }
  /** (AC1) An employer account whose sign-in session Truthboard hasn't recorded yet: not signed in until `begin`. */
  | { state: "needs-session"; provider: IdentityProviderName; subject: string; userId: string; sessionId: string; startedAtMs: number }
  | {
      state: "ready";
      tokenIdentifier: string;
      userId: string;
      role: Role;
      sessionType: SessionType;
      /** (AC1) For an employer account: Truthboard's record of this sign-in session and when it started. */
      signInSessionId?: string;
      sessionStartedAt?: number;
    };

const SESSION_TYPE: Record<Role, SessionType> = {
  candidate: "candidate-web",
  recruiter: "recruiter-web",
  operator: "operator-web",
};

const ANONYMOUS: Session = { state: "anonymous" };

/** The identity link for a provider and subject. Two links for one person fail closed (`unique` throws). */
export async function findLink(ctx: QueryCtx | MutationCtx, provider: IdentityProviderName, subject: string) {
  return await ctx.db
    .query("identities")
    .withIndex("by_provider_subject", (q) => q.eq("provider", provider).eq("subject", subject))
    .unique();
}

/**
 * The only place a session is derived: the identity adapter's token-to-claims step. Identity comes from the verified
 * token, reduced to a provider and subject; the user comes from the `identities` link for that provider and subject
 * (never the raw issuer string); the role comes from `users`; the session type comes from the role. Company membership
 * is not a session claim: authz reads `memberships` on every request. Nothing the browser sends (a claim in the token,
 * an argument, a header) is read as a role, organization, membership or session type.
 *
 * Fails closed to anonymous for a token from an issuer this deployment does not trust right now (including the stand-in
 * once it is disabled), for a subject whose provider reported it deleted, and for a link whose user is missing.
 * (AC1) An employer account also needs a sign-in session Truthboard recorded and hasn't ended (`signInSessions`):
 * none yet is `needs-session` (recorded by `session.begin`); an ended one, one recorded for another user, or a token
 * naming no usable session is anonymous.
 * Two links for one provider and subject throw rather than pick one.
 */
export async function resolveSession(ctx: QueryCtx | MutationCtx): Promise<Session> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return ANONYMOUS;
  const provider = providerForIssuer(identity.issuer, process.env);
  if (!provider) return ANONYMOUS;

  const deleted = await ctx.db
    .query("webhookEvents")
    .withIndex("by_provider_type_subject", (q) => q.eq("provider", provider).eq("type", "user.deleted").eq("subject", identity.subject))
    .first();
  if (deleted) return ANONYMOUS;

  // Keyed by provider and subject, not by the issuer string: the same person must reach the same user however the
  // provider's issuer is spelled (a trailing slash, for one), or role choice could create a second user.
  const link = await findLink(ctx, provider, identity.subject);
  if (!link) return { state: "needs-role", provider, subject: identity.subject, tokenIdentifier: identity.tokenIdentifier };

  const user = await ctx.db
    .query("users")
    .withIndex("by_id", (q) => q.eq("_id", link.userId))
    .unique();
  if (!user) return ANONYMOUS;
  const ready = {
    state: "ready" as const,
    tokenIdentifier: identity.tokenIdentifier,
    userId: user._id,
    role: user.role,
    sessionType: SESSION_TYPE[user.role],
  };
  if (user.role !== "recruiter") return ready;

  // (AC1) An employer account's session must be one Truthboard recorded and hasn't ended. A token that names no
  // usable session is never trusted; a session recorded for another user is never borrowed. Its age against the
  // company's session length is checked by authz, which reads the company's policy.
  const claims = sessionClaimsFor(provider, identity as unknown as Record<string, unknown>);
  if (!claims) return ANONYMOUS;
  const row = await ctx.db
    .query("signInSessions")
    .withIndex("by_provider_session", (q) => q.eq("provider", provider).eq("sessionId", claims.sessionId))
    .unique();
  if (!row) return { state: "needs-session", provider, subject: identity.subject, userId: user._id, sessionId: claims.sessionId, startedAtMs: claims.startedAtMs };
  if (row.userId !== user._id || row.endedAt !== undefined) return ANONYMOUS;
  return { ...ready, signInSessionId: row._id, sessionStartedAt: row.startedAt };
}
