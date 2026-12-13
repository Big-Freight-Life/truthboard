import type { IdentityAdapter, IdentityProviderName } from "./adapter";
import { createStandInAdapter } from "./standInAdapter";

type Env = Record<string, string | undefined>;

/**
 * The adapter for a provider on this deployment. The stand-in throws unless the deployment allows it; the real
 * provider's adapter does not exist until the final phase (F1), so asking for it throws rather than falling back.
 */
export function identityAdapterFor(provider: IdentityProviderName, env: Env): IdentityAdapter {
  switch (provider) {
    case "stand-in":
      return createStandInAdapter(env, { webhookSecret: env.TRUTHBOARD_STAND_IN_WEBHOOK_SECRET });
    case "clerk":
      throw new Error("The real identity adapter is connected in the final phase (F1); there is no fallback.");
  }
}
