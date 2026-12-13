import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { IdentityProviderName } from "./adapter";
import { providerForIssuer } from "./authProviders";

export type Role = "candidate" | "recruiter" | "operator";
export type SessionType = "candidate-web" | "recruiter-web" | "operator-web";

export type Session =
  | { state: "anonymous" }
  | { state: "needs-role"; provider: IdentityProviderName; subject: string; tokenIdentifier: string }
  | { state: "ready"; tokenIdentifier: string; userId: string; role: Role; sessionType: SessionType };

const SESSION_TYPE: Record<Role, SessionType> = {
  candidate: "candidate-web",
  recruiter: "recruiter-web",
  operator: "operator-web",
};

const ANONYMOUS: Session = { state: "anonymous" };

/**
 * The only place a session is derived: the identity adapter's token-to-claims step. Identity comes from the verified
 * token, reduced to a provider and subject; the user comes from the `identities` link; the role comes from `users`; the
 * session type comes from the role. Company membership is not a session claim: authz reads `memberships` on every
 * request. Nothing the browser sends (a claim in the token, an argument, a header) is read as a role, organization,
 * membership or session type.
 *
 * Fails closed to anonymous for a token from an issuer this deployment does not trust right now (including the stand-in
 * once it is disabled), for a subject whose provider reported it deleted, and for a link whose user is missing.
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

  const link = await ctx.db
    .query("identities")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
  if (!link) return { state: "needs-role", provider, subject: identity.subject, tokenIdentifier: identity.tokenIdentifier };
  if (link.provider !== provider || link.subject !== identity.subject) return ANONYMOUS;

  const user = await ctx.db
    .query("users")
    .withIndex("by_id", (q) => q.eq("_id", link.userId))
    .unique();
  if (!user) return ANONYMOUS;
  return {
    state: "ready",
    tokenIdentifier: identity.tokenIdentifier,
    userId: user._id,
    role: user.role,
    sessionType: SESSION_TYPE[user.role],
  };
}
