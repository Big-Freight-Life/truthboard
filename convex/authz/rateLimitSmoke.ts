import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation } from "../_generated/server";

type Env = Record<string, string | undefined>;

/**
 * (RL1) TEST-ONLY: a concurrency check of the token bucket against a real backend. The CI step
 * `scripts/ci/rate-limit-concurrency.sh` calls `burst` on the local deployment, which fires many takes from one bucket
 * at once as separate transactions and reports how many were granted. Every function refuses unless the deployment
 * opts in with TRUTHBOARD_RATE_LIMIT_SMOKE=1, is local (loopback cloud URL) and has no real issuer.
 */
export function rateLimitSmokeEnabled(_env: Env): boolean {
  return false;
}

export const take = internalMutation({
  args: { subject: v.string(), capacity: v.number() },
  handler: async (): Promise<boolean> => {
    throw new ConvexError("not_implemented");
  },
});

export const burst = internalAction({
  args: { subject: v.string(), capacity: v.number(), attempts: v.number() },
  handler: async (): Promise<{ granted: number; refused: number; failed: number; afterwards: boolean }> => {
    throw new ConvexError("not_implemented");
  },
});
