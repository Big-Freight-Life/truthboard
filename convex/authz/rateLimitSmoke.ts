import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalMutation } from "../_generated/server";
import { realIssuerConfigured } from "../identity/authProviders";
import { isLoopbackUrl } from "./e2eSeed";
import { takeTokens } from "./rateLimit";

type Env = Record<string, string | undefined>;

/** The bucket the check drains: refills once an hour, so nothing refills while it runs. */
const SMOKE_USE = "ci.rate-limit-smoke";
const SMOKE_REFILL_MS = 3_600_000;
const MAX_ATTEMPTS = 100;

/**
 * (RL1) TEST-ONLY: a concurrency check of the token bucket against a real backend. The CI step
 * `scripts/ci/rate-limit-concurrency.sh` calls `burst` on the local deployment, which fires many takes from one bucket
 * at once as separate transactions and reports how many were granted. Every function refuses unless the deployment
 * opts in with TRUTHBOARD_RATE_LIMIT_SMOKE=1, is local (loopback cloud URL) and has no real issuer.
 */
export function rateLimitSmokeEnabled(env: Env): boolean {
  return env.TRUTHBOARD_RATE_LIMIT_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);
}

function requireEnabled(): void {
  if (!rateLimitSmokeEnabled(process.env)) throw new ConvexError("rate_limit_smoke_disabled");
}

/** One take of one token from the smoke bucket of `subject`. */
export const take = internalMutation({
  args: { subject: v.string(), capacity: v.number() },
  handler: async (ctx, { subject, capacity }): Promise<boolean> => {
    requireEnabled();
    const decision = await takeTokens(ctx, { use: SMOKE_USE, subject, limit: { capacity, refillEveryMs: SMOKE_REFILL_MS } });
    return decision.ok;
  },
});

/**
 * Fires `attempts` takes at once, each its own transaction, then one more after they all finish. A sound bucket grants
 * exactly `capacity` of them (`failed` counts takes the backend gave up on after retrying a conflict) and refuses the
 * one afterwards.
 */
export const burst = internalAction({
  args: { subject: v.string(), capacity: v.number(), attempts: v.number() },
  handler: async (ctx, { subject, capacity, attempts }): Promise<{ granted: number; refused: number; failed: number; afterwards: boolean }> => {
    requireEnabled();
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > MAX_ATTEMPTS) throw new ConvexError("rate_limit_smoke_attempts");
    const results = await Promise.allSettled(
      Array.from({ length: attempts }, () => ctx.runMutation(internal.authz.rateLimitSmoke.take, { subject, capacity })),
    );
    const granted = results.filter((r) => r.status === "fulfilled" && r.value).length;
    const refused = results.filter((r) => r.status === "fulfilled" && !r.value).length;
    const afterwards = await ctx.runMutation(internal.authz.rateLimitSmoke.take, { subject, capacity });
    return { granted, refused, failed: attempts - granted - refused, afterwards };
  },
});
