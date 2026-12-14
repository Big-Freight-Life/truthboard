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

/** The shortest refill interval: one token a second. */
export const MIN_REFILL_MS = 1000;

function checkLimit(use: string, limit: RateLimit): void {
  const ok = RATE_LIMIT_USE.test(use) &&
    Number.isInteger(limit.capacity) && limit.capacity >= 1 && limit.capacity <= MAX_CAPACITY &&
    Number.isInteger(limit.refillEveryMs) && limit.refillEveryMs >= MIN_REFILL_MS;
  if (!ok) throw new ConvexError("rate_limit_invalid");
}

/** Refuses a malformed limit table: a bad use name, capacity or refill interval. */
export function checkRateLimits(limits: Record<string, RateLimit>): void {
  for (const [use, limit] of Object.entries(limits)) checkLimit(use, limit);
}

/** The bucket key: SHA-256 of the use and the subject, with a separator a use cannot contain. */
async function bucketKey(use: string, subject: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${use}\u0000${subject}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Takes `cost` tokens from the bucket of (use, subject) under `limit`, at time `now`. */
export async function takeTokens(
  ctx: MutationCtx,
  { use, subject, limit, cost = 1, now = Date.now() }: { use: string; subject: string; limit: RateLimit; cost?: number; now?: number },
): Promise<RateDecision> {
  checkLimit(use, limit);
  if (typeof subject !== "string" || subject.length === 0 || subject.length > MAX_SUBJECT_LENGTH) throw new ConvexError("rate_limit_invalid_subject");
  if (!Number.isInteger(cost) || cost < 1 || cost > limit.capacity) throw new ConvexError("rate_limit_invalid_cost");
  if (!Number.isFinite(now)) throw new ConvexError("rate_limit_invalid_time");
  const key = await bucketKey(use, subject);
  const bucket = await ctx.db.query("rateBuckets").withIndex("by_key", (q) => q.eq("key", key)).unique();
  // A new bucket is full. A clock that goes backwards refills nothing.
  const elapsed = bucket === null ? 0 : Math.max(0, now - bucket.updatedAt);
  const available = bucket === null ? limit.capacity : Math.min(limit.capacity, bucket.tokens + elapsed / limit.refillEveryMs);
  if (available < cost) return { ok: false, retryAfterMs: Math.ceil((cost - available) * limit.refillEveryMs) };
  const tokens = available - cost;
  const updatedAt = bucket === null ? now : Math.max(now, bucket.updatedAt);
  if (bucket === null) await ctx.db.insert("rateBuckets", { key, tokens, updatedAt });
  else await ctx.db.patch(bucket._id, { tokens, updatedAt });
  return { ok: true, remaining: Math.floor(tokens) };
}

/** The plain refusal a caller shows: "Too many attempts. Try again in about N minutes." */
export function rateLimitedError(retryAfterMs: number): RateLimitedError {
  const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  const minutes = Math.ceil(retryAfterSeconds / 60);
  const when = minutes <= 1 ? "in a minute" : minutes <= 90 ? `in about ${minutes} minutes` : `in about ${Math.ceil(retryAfterSeconds / 3600)} hours`;
  return { code: "rate_limited", message: `Too many attempts. Try again ${when}.`, retryAfterSeconds };
}

/** Takes the tokens under `limit`, or throws `ConvexError(rateLimitedError(...))`. */
export async function enforceLimit(
  ctx: MutationCtx,
  args: { use: string; subject: string; limit: RateLimit; cost?: number; now?: number },
): Promise<void> {
  const decision = await takeTokens(ctx, args);
  if (!decision.ok) throw new ConvexError(rateLimitedError(decision.retryAfterMs));
}

/** Takes the tokens for a registered use, or throws `rate_limited` with a plain message. */
export async function enforceRateLimit(ctx: MutationCtx, use: RateLimitUse, subject: string, cost = 1): Promise<void> {
  const limits: Record<string, RateLimit> = RATE_LIMITS;
  const limit = limits[use];
  if (limit === undefined) throw new ConvexError("rate_limit_unknown_use");
  await enforceLimit(ctx, { use, subject, limit, cost });
}
