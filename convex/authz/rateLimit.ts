import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";

/**
 * (RL1) Rate limits: one token bucket per use and subject, over the protected `rateBuckets` table.
 *
 * CONTRACT (published before the implementation):
 *  - A use (`candidate.request`, `public.support`, ...) has a capacity (the burst) and a refill interval (one token per
 *    `refillEveryMs`, continuously). A bucket starts full. Taking `cost` tokens succeeds only if that many are left;
 *    a refused take changes nothing.
 *  - The subject is opaque (a user id, an email, an agent token id, a proof link), normalised by the caller (trimmed,
 *    emails lower-cased). The stored key is a SHA-256 hash of the use and the subject, so the table holds no email or
 *    token in plain text; it is not secret for a guessable subject such as an email (see TODO(F1) on `bucketKey`).
 *    A limit depends only on its use and its subject: never on who the subject is (no role, no candidate attribute).
 *  - A use may also have a global ceiling: one more bucket for the whole use, taken with every subject's, so a flood of
 *    made-up subjects cannot get around the limit. A take succeeds only if both buckets have the tokens, and takes from
 *    both or neither.
 *  - A failed attempt must RETURN, not throw. A Convex mutation that throws rolls back all its writes, the take
 *    included, so a caller that takes a token and then throws (a wrong code, a failed sign-in) gives unlimited guesses.
 *    `rateLimitedAttempt` / `limitAttempt` take the tokens, then run the attempt, which returns `{ ok: false, reason }`
 *    on failure; the mutation then commits and the take is kept.
 *  - A refused request is never dropped silently: the helpers throw `ConvexError` with `code: "rate_limited"` (only
 *    when refused, so before any token is taken and nothing is lost by the rollback),
 *    a plain message and `retryAfterSeconds`, for the caller to show. The message is the same for every use, subject
 *    and outcome ("Too many attempts. Try again in about N minutes.", N rounded up, never under 1), so it cannot tell
 *    anyone whether an account or an email exists.
 *  - A bucket records when it will be full again (`fullAt`). From then on it is the same as no bucket: a take treats it
 *    as full, and `sweepRateBuckets` may delete it, in bounded batches through the `by_full_at` index. Deleting a full
 *    bucket never changes the next decision. JOB1 schedules the sweep.
 *  - Each take reads and writes its buckets in the caller's transaction, so concurrent takes never overspend: Convex
 *    retries or fails the conflicting one. The proof is `scripts/ci/rate-limit-concurrency.sh` against the local
 *    backend; convex-test runs mutations one at a time, so its tests check the arithmetic only.
 *  - The reveal cap is not here: it stays R2's transactional counter.
 */
export type RateLimit = { capacity: number; refillEveryMs: number };
/** A registered use's limit per subject, and optionally a global ceiling for the whole use. */
export type RateLimitRule = RateLimit & { global?: RateLimit };
/** What an attempt returns: a failure is a value, never a throw, so the take is kept (see the contract). */
export type AttemptOutcome<T> = { ok: true; value: T } | { ok: false; reason: string };
export type RateDecision = { ok: true; remaining: number } | { ok: false; retryAfterMs: number };
export type RateLimitedError = { code: "rate_limited"; message: string; retryAfterSeconds: number };

/** `area.action`, lower case: `public.support`, `agent.token`. */
export const RATE_LIMIT_USE = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
export const MAX_CAPACITY = 10_000;
export const MAX_SUBJECT_LENGTH = 512;

/**
 * The limits each caller uses, by use. Empty until a slice adds a caller (agent tokens M1, public forms DR1/SP1/RP1,
 * proof-link opens X2, ...): each adds its use here with its numbers (and a global ceiling where a caller can make up
 * subjects) and a test, and calls `rateLimitedAttempt`.
 */
export const RATE_LIMITS = {
  // (I1) Invite page visits counted as "opened", per link: a burst of 500, then one every 6 seconds (600 an hour). A
  // refused take only skips the count; the page still opens. Counts are best effort, never a gate.
  "invite.open": { capacity: 500, refillEveryMs: 6_000 },
  // (I1) Applicant invite emails per company, one token per address: 1,000 a day.
  "invite.email": { capacity: 1_000, refillEveryMs: 86_400 },
  // (AC1) Company exports per company: 5 at once, then one every 12 minutes. Each is a large read.
  "company.export": { capacity: 5, refillEveryMs: 720_000 },
  // (AC1) Scheduling or cancelling a company's closure, per company: 10 at once, then one every 6 minutes.
  "company.closure": { capacity: 10, refillEveryMs: 360_000 },
} as const satisfies Record<string, RateLimitRule>;
export type RateLimitUse = keyof typeof RATE_LIMITS;

/** The shortest refill interval: one token a second. */
export const MIN_REFILL_MS = 1000;

/** The sweep deletes at most this many full buckets per call. */
export const DEFAULT_SWEEP_BATCH = 100;
export const MAX_SWEEP_BATCH = 500;

function checkLimit(use: string, limit: RateLimit): void {
  const ok = RATE_LIMIT_USE.test(use) &&
    Number.isInteger(limit.capacity) && limit.capacity >= 1 && limit.capacity <= MAX_CAPACITY &&
    Number.isInteger(limit.refillEveryMs) && limit.refillEveryMs >= MIN_REFILL_MS;
  if (!ok) throw new ConvexError("rate_limit_invalid");
}

/** Refuses a malformed limit table: a bad use name, capacity or refill interval, per subject or global. */
export function checkRateLimits(limits: Record<string, RateLimitRule>): void {
  for (const [use, rule] of Object.entries(limits)) {
    checkLimit(use, rule);
    if (rule.global !== undefined) checkLimit(use, rule.global);
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The bucket key of (use, subject): SHA-256 of the use and the subject, with a separator a use cannot contain.
 * TODO(F1): switch to HMAC-SHA-256 keyed with a deployment secret. A plain hash keeps emails out of the table, but anyone
 * holding the table can still test a guessed email against it.
 */
function bucketKey(use: string, subject: string): Promise<string> {
  return sha256Hex(`${use}\u0000${subject}`);
}

/** The use's global bucket. Its input has no NUL and every subject key's input has one, so the two never collide. */
function globalKey(use: string): Promise<string> {
  return sha256Hex(`${use}\u0001`);
}

type Plan =
  | { ok: true; key: string; bucket: Doc<"rateBuckets"> | null; tokens: number; updatedAt: number; fullAt: number }
  | { ok: false; retryAfterMs: number };

/** What taking `cost` tokens from `bucket` under `limit` at `now` would leave, or how long to wait. Writes nothing. */
async function plan(ctx: MutationCtx, key: string, limit: RateLimit, cost: number, now: number): Promise<Plan> {
  const bucket = await ctx.db.query("rateBuckets").withIndex("by_key", (q) => q.eq("key", key)).unique();
  // A new bucket is full, and so is one whose `fullAt` has passed: the same as no bucket, so the sweep may delete it.
  // A clock that goes backwards refills nothing.
  const elapsed = bucket === null ? 0 : Math.max(0, now - bucket.updatedAt);
  const available = bucket === null || now >= bucket.fullAt
    ? limit.capacity
    : Math.min(limit.capacity, bucket.tokens + elapsed / limit.refillEveryMs);
  if (available < cost) return { ok: false, retryAfterMs: Math.ceil((cost - available) * limit.refillEveryMs) };
  const tokens = available - cost;
  const updatedAt = bucket === null ? now : Math.max(now, bucket.updatedAt);
  // Rounded up, so a bucket is never counted full before it has refilled.
  const fullAt = updatedAt + Math.ceil((limit.capacity - tokens) * limit.refillEveryMs);
  return { ok: true, key, bucket, tokens, updatedAt, fullAt };
}

async function commit(ctx: MutationCtx, { key, bucket, tokens, updatedAt, fullAt }: Extract<Plan, { ok: true }>): Promise<void> {
  if (bucket === null) await ctx.db.insert("rateBuckets", { key, tokens, updatedAt, fullAt });
  else await ctx.db.patch(bucket._id, { tokens, updatedAt, fullAt });
}

type TakeArgs = { use: string; subject: string; limit: RateLimit; global?: RateLimit; cost?: number; now?: number };

/**
 * Takes `cost` tokens from the bucket of (use, subject) under `limit`, and from the use's global bucket under `global`
 * when given, at time `now`: from both, or (refused, with the longer wait) from neither.
 */
export async function takeTokens(ctx: MutationCtx, { use, subject, limit, global, cost = 1, now = Date.now() }: TakeArgs): Promise<RateDecision> {
  checkLimit(use, limit);
  if (global !== undefined) checkLimit(use, global);
  if (typeof subject !== "string" || subject.length === 0 || subject.length > MAX_SUBJECT_LENGTH) throw new ConvexError("rate_limit_invalid_subject");
  if (!Number.isInteger(cost) || cost < 1 || cost > limit.capacity || (global !== undefined && cost > global.capacity)) {
    throw new ConvexError("rate_limit_invalid_cost");
  }
  if (!Number.isFinite(now)) throw new ConvexError("rate_limit_invalid_time");
  const plans = [await plan(ctx, await bucketKey(use, subject), limit, cost, now)];
  if (global !== undefined) plans.push(await plan(ctx, await globalKey(use), global, cost, now));
  const waits = plans.flatMap((p) => (p.ok ? [] : [p.retryAfterMs]));
  if (waits.length > 0) return { ok: false, retryAfterMs: Math.max(...waits) };
  const granted = plans.flatMap((p) => (p.ok ? [p] : []));
  for (const p of granted) await commit(ctx, p);
  return { ok: true, remaining: Math.min(...granted.map((p) => Math.floor(p.tokens))) };
}

/**
 * The plain refusal a caller shows: "Too many attempts. Try again in about N minutes.", N rounded up and never under 1.
 * It depends only on the wait, never on the use or the subject, so it is the same whether an account or email exists.
 */
export function rateLimitedError(retryAfterMs: number): RateLimitedError {
  const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  const minutes = Math.ceil(retryAfterSeconds / 60); // at least 1, as retryAfterSeconds is
  const unit = minutes === 1 ? "minute" : "minutes";
  return { code: "rate_limited", message: `Too many attempts. Try again in about ${minutes} ${unit}.`, retryAfterSeconds };
}

/**
 * Limits an attempt that can fail. Takes the tokens first: refused, it throws `ConvexError(rateLimitedError(...))`
 * before any token is taken (nothing is lost by the rollback). Then it runs `attempt`, which must report failure by
 * RETURNING `{ ok: false, reason }`: the mutation then commits and the take is kept. An attempt that throws rolls the
 * take back with everything else, so a wrong code that throws would give unlimited guesses. A malformed outcome is
 * refused (`rate_limit_bad_outcome`), as it can only be a bug.
 */
export async function limitAttempt<T>(ctx: MutationCtx, args: TakeArgs, attempt: () => Promise<AttemptOutcome<T>>): Promise<AttemptOutcome<T>> {
  const decision = await takeTokens(ctx, args);
  if (!decision.ok) throw new ConvexError(rateLimitedError(decision.retryAfterMs));
  const outcome: unknown = await attempt();
  const shaped = typeof outcome === "object" && outcome !== null &&
    ((outcome as { ok?: unknown }).ok === true ||
      ((outcome as { ok?: unknown }).ok === false && typeof (outcome as { reason?: unknown }).reason === "string" && (outcome as { reason: string }).reason.length > 0));
  if (!shaped) throw new ConvexError("rate_limit_bad_outcome");
  return outcome as AttemptOutcome<T>;
}

/** `limitAttempt` for a registered use, with its per-subject limit and global ceiling from `RATE_LIMITS`. */
export async function rateLimitedAttempt<T>(
  ctx: MutationCtx,
  use: RateLimitUse,
  subject: string,
  attempt: () => Promise<AttemptOutcome<T>>,
  cost = 1,
): Promise<AttemptOutcome<T>> {
  const rules: Record<string, RateLimitRule> = RATE_LIMITS;
  const rule = rules[use];
  if (rule === undefined) throw new ConvexError("rate_limit_unknown_use");
  return limitAttempt(ctx, { use, subject, limit: { capacity: rule.capacity, refillEveryMs: rule.refillEveryMs }, global: rule.global, cost }, attempt);
}

/**
 * Deletes up to `batchSize` buckets that are full by `now`, oldest `fullAt` first. A full bucket is the same as no
 * bucket, so this never changes a decision. `more` says whether full buckets remain for another call.
 */
export async function sweepFullBuckets(
  ctx: MutationCtx,
  { now = Date.now(), batchSize = DEFAULT_SWEEP_BATCH }: { now?: number; batchSize?: number } = {},
): Promise<{ deleted: number; more: boolean }> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_SWEEP_BATCH) throw new ConvexError("rate_limit_invalid_batch");
  if (!Number.isFinite(now)) throw new ConvexError("rate_limit_invalid_time");
  const full = await ctx.db.query("rateBuckets").withIndex("by_full_at", (q) => q.lte("fullAt", now)).take(batchSize + 1);
  const batch = full.slice(0, batchSize);
  for (const bucket of batch) await ctx.db.delete(bucket._id);
  return { deleted: batch.length, more: full.length > batchSize };
}

/** (JOB1 schedules this.) Deletes one bounded batch of full buckets. Internal: no client can call it. */
export const sweepRateBuckets = internalMutation({
  args: { batchSize: v.optional(v.number()) },
  handler: (ctx, { batchSize }) => sweepFullBuckets(ctx, { batchSize }),
});
