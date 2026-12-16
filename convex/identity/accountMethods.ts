import { ConvexError } from "convex/values";
import type { ActionCtx } from "../_generated/server";
import { IdentityAdapterError, type SignInMethods } from "./adapter";
import { identityAdapterFor } from "./adapterFor";
import { providerForIssuer } from "./authProviders";

export type MethodChange = { kind: "removePasskey"; passkeyId: string } | { kind: "disconnectGoogle" } | { kind: "turnOffTwoStep" };

/**
 * (AC1) Makes a sign-in method change at the provider, through the identity adapter, for the signed-in person (the
 * subject comes from the verified token, never from input), and returns the methods the provider reports afterwards
 * (null when it reports none). The caller has already authorized and checked the change in convex/authz.
 */
export async function applyFactorChange(ctx: ActionCtx, change: MethodChange): Promise<SignInMethods | null> {
  const identity = await ctx.auth.getUserIdentity();
  const provider = identity ? providerForIssuer(identity.issuer, process.env) : null;
  if (!identity || !provider) throw new ConvexError("forbidden");
  const adapter = identityAdapterFor(provider, process.env);
  const subject = identity.subject;
  try {
    if (change.kind === "removePasskey") await adapter.factors.removePasskey({ subject, passkeyId: change.passkeyId });
    else if (change.kind === "disconnectGoogle") await adapter.factors.disconnectGoogle({ subject });
    else await adapter.factors.turnOffTwoStep({ subject });
    return await adapter.factors.read(subject);
  } catch (error) {
    if (error instanceof IdentityAdapterError) throw new ConvexError(error.code);
    throw error;
  }
}
