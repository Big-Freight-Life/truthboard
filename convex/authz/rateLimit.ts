import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";

/**
 * (RL1) Rate limits: one token bucket per use and subject, over the protected `rateBuckets` table.
 *
 * CONTRACT (published before the implementation):
 *  - A use (`candidate.request`, `public.support`, ...) has a capacity (the burst) and a refill interval (one token per
 *    `refillEveryMs`, continuously). A bucket starts full. Taking `cost` tokens succeeds only if that many are left;
 *    a refused take changes nothing.
 *  - The subject is opaque (a user id, an email, an agent token id, a proof link). The stored key is a SHA-256 hash of
 *    the use and the subject, so the table never holds an email or token. A limit depends only on its use and its
 *    subject: never on who the subject is (no role, no candidate attribute).
 *  - A refused request is never dropped silently: `enforceRateLimit` throws `ConvexError` with `code: "rate_limited"`,
 *    a plain message and `retryAfterSeconds`, for the caller to show.
 *  - Each take reads and writes its bucket in the caller's transaction, so concurrent takes never overspend: Convex
 *    retries or fails the conflicting one.
 *  - The reveal cap is not here: it stays R2's transactional counter.
 */
export type RateLimit = { capacity: number; refillEveryMs: number };
export type RateDecision = { ok: true; remaining: number } | { ok: false; retryAfterMs: number };
export type RateLimitedError = { code: "rate_limited"; message: string; retryAfterSeconds: number };

/** `area.action`, lower case: `public.support`, `agent.token`. */
export const RATE_LIMIT_USE = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
export const MAX_CAPACITY = 10_000;
export const MAX_SUBJECT_LENGTH = 512;

/**
 * The limits each caller uses, by use. Empty until a slice adds a caller (agent tokens M1, public forms DR1/SP1/RP1,
 * proof-link opens X2, ...): each adds its use here with its numbers and a test, and calls `enforceRateLimit`.
 */
export const RATE_LIMITS = {} as const satisfies Record<string, RateLimit>;
export type RateLimitUse = keyof typeof RATE_LIMITS;

/** Refuses a malformed limit table: a bad use name, capacity or refill interval. */
export function checkRateLimits(_limits: Record<string, RateLimit>): void {
  throw new ConvexError("not_implemented");
}

/** Takes `cost` tokens from the bucket of (use, subject) under `limit`, at time `now`. */
export async function takeTokens(
  _ctx: MutationCtx,
  _args: { use: string; subject: string; limit: RateLimit; cost?: number; now?: number },
): Promise<RateDecision> {
  throw new ConvexError("not_implemented");
}

/** The plain refusal a caller shows: "Too many attempts. Try again in about N minutes." */
export function rateLimitedError(_retryAfterMs: number): RateLimitedError {
  throw new ConvexError("not_implemented");
}

/** Takes the tokens under `limit`, or throws `ConvexError(rateLimitedError(...))`. */
export async function enforceLimit(
  _ctx: MutationCtx,
  _args: { use: string; subject: string; limit: RateLimit; cost?: number; now?: number },
): Promise<void> {
  throw new ConvexError("not_implemented");
}

/** Takes the tokens for a registered use, or throws `rate_limited` with a plain message. */
export async function enforceRateLimit(_ctx: MutationCtx, _use: RateLimitUse, _subject: string, _cost = 1): Promise<void> {
  throw new ConvexError("not_implemented");
}
