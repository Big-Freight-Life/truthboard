import type { MutationCtx, QueryCtx } from "../_generated/server";
import { identityAdapterFor } from "./adapterFor";
import { providerForIssuer } from "./authProviders";
import { resolveSession } from "./resolveSession";

/**
 * (J1) The signed-in person's provider-verified email, through the identity adapter (`emails.verified`), or null.
 * Only for a session that is ready (a user with a role, from a trusted issuer, not deleted). Authz reads it for one
 * request: the work-email domain checks of company setup and invitation acceptance. It is never stored as an authority
 * and never a source of membership or role.
 */
export async function verifiedEmail(ctx: QueryCtx | MutationCtx): Promise<string | null> {
  const session = await resolveSession(ctx);
  if (session.state !== "ready") return null;
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const provider = providerForIssuer(identity.issuer, process.env);
  if (!provider) return null;
  // Convex maps an OIDC provider's `email_verified` claim to `emailVerified`, but passes a custom-JWT issuer's claims
  // through as they are (the stand-in's token arrives with `email_verified`). Either name is the same claim; the adapter
  // still accepts only a boolean true.
  const emailVerified = identity.emailVerified ?? (identity as { email_verified?: unknown }).email_verified;
  return identityAdapterFor(provider, process.env).emails.verified({ email: identity.email, emailVerified });
}
