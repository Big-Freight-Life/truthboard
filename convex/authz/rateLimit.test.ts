import { readFileSync } from "node:fs";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { REAL_ISSUER_ENV } from "../identity/authProviders";
import schema from "../schema";
import { modules } from "../test.setup";
import { checkRateLimits, enforceLimit, MAX_CAPACITY, MAX_SUBJECT_LENGTH, RATE_LIMITS, rateLimitedError, takeTokens, type RateLimit } from "./rateLimit";
import { rateLimitSmokeEnabled } from "./rateLimitSmoke";

const HOUR = 3_600_000;
const limit: RateLimit = { capacity: 3, refillEveryMs: 20 * 60_000 }; // 3 at once, then one every 20 minutes
const T0 = 1_800_000_000_000;

const world = () => convexTest(schema, modules);
type T = ReturnType<typeof world>;
const take = (t: T, args: { use?: string; subject?: string; limit?: RateLimit; cost?: number; now: number }) =>
  t.run((ctx) => takeTokens(ctx, { use: args.use ?? "public.support", subject: args.subject ?? "someone@example.com", limit: args.limit ?? limit, cost: args.cost, now: args.now }));
const buckets = (t: T) => t.run((ctx) => ctx.db.query("rateBuckets").collect());
const outcome = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (error: unknown) => {
      const data = (error as { data?: unknown }).data;
      return typeof data === "string" ? data : data ?? String(error);
    },
  );

describe("(RL1) the limit table", () => {
  it("the registered limits are well formed", () => {
    expect(() => checkRateLimits(RATE_LIMITS)).not.toThrow();
  });

  it("refuses a bad use name, capacity or refill interval", () => {
    for (const use of ["support", "Public.support", "public.", ".support", "public support", "public.sup port", "public_x.y"]) {
      expect(() => checkRateLimits({ [use]: limit }), use).toThrow("rate_limit_invalid");
    }
    for (const capacity of [0, -1, 1.5, MAX_CAPACITY + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => checkRateLimits({ "public.support": { ...limit, capacity } }), String(capacity)).toThrow("rate_limit_invalid");
    }
    for (const refillEveryMs of [0, -1, 999, 1000.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => checkRateLimits({ "public.support": { ...limit, refillEveryMs } }), String(refillEveryMs)).toThrow("rate_limit_invalid");
    }
    expect(() => checkRateLimits({ "public.support": { capacity: 1, refillEveryMs: 1000 } })).not.toThrow();
    expect(() => checkRateLimits({ "agent.token-open": { capacity: MAX_CAPACITY, refillEveryMs: HOUR } })).not.toThrow();
  });
});

describe("(RL1) the token bucket", () => {
  it("starts full, grants the burst, then refuses with the time until the next token and changes nothing", async () => {
    const t = world();
    expect(await take(t, { now: T0 })).toEqual({ ok: true, remaining: 2 });
    expect(await take(t, { now: T0 })).toEqual({ ok: true, remaining: 1 });
    expect(await take(t, { now: T0 })).toEqual({ ok: true, remaining: 0 });
    const before = await buckets(t);
    expect(await take(t, { now: T0 })).toEqual({ ok: false, retryAfterMs: limit.refillEveryMs });
    expect(await take(t, { now: T0 + 5 * 60_000 })).toEqual({ ok: false, retryAfterMs: 15 * 60_000 });
    expect(await buckets(t)).toEqual(before);
  });

  it("refills one token per interval, continuously, and never above capacity", async () => {
    const t = world();
    for (let i = 0; i < 3; i++) await take(t, { now: T0 });
    expect(await take(t, { now: T0 + limit.refillEveryMs })).toEqual({ ok: true, remaining: 0 });
    expect((await take(t, { now: T0 + limit.refillEveryMs })).ok).toBe(false);
    // Half an interval later there is half a token: still refused, half an interval to wait.
    expect(await take(t, { now: T0 + 1.5 * limit.refillEveryMs })).toEqual({ ok: false, retryAfterMs: limit.refillEveryMs / 2 });
    // Remaining counts whole tokens only: 1.5 available, one taken, half a token left shows as 0.
    const t2 = world();
    for (let i = 0; i < 3; i++) await take(t2, { now: T0 });
    expect(await take(t2, { now: T0 + 1.5 * limit.refillEveryMs })).toEqual({ ok: true, remaining: 0 });
    // A day later the bucket is full again, but no fuller than capacity.
    const later = T0 + 24 * HOUR;
    const results = [];
    for (let i = 0; i < 5; i++) results.push((await take(t, { now: later })).ok);
    expect(results).toEqual([true, true, true, false, false]);
  });

  it("takes a cost of several tokens, and refuses a cost it could never grant", async () => {
    const t = world();
    expect(await take(t, { cost: 2, now: T0 })).toEqual({ ok: true, remaining: 1 });
    expect(await take(t, { cost: 2, now: T0 })).toEqual({ ok: false, retryAfterMs: limit.refillEveryMs });
    for (const cost of [0, -1, 1.5, 4, Number.NaN]) {
      expect(await outcome(take(t, { cost, now: T0 })), String(cost)).toBe("rate_limit_invalid_cost");
    }
  });

  it("refuses a malformed use, subject or limit at the call", async () => {
    const t = world();
    expect(await outcome(take(t, { use: "Support", now: T0 }))).toBe("rate_limit_invalid");
    expect(await outcome(take(t, { limit: { capacity: 0, refillEveryMs: HOUR }, now: T0 }))).toBe("rate_limit_invalid");
    expect(await outcome(take(t, { subject: "", now: T0 }))).toBe("rate_limit_invalid_subject");
    expect(await outcome(take(t, { subject: "x".repeat(MAX_SUBJECT_LENGTH + 1), now: T0 }))).toBe("rate_limit_invalid_subject");
    expect(await outcome(take(t, { subject: "x".repeat(MAX_SUBJECT_LENGTH), now: T0 }))).toBe("ok");
    expect(await outcome(take(t, { now: Number.NaN }))).toBe("rate_limit_invalid_time");
  });

  it("a clock that goes backwards refills nothing and never goes below zero", async () => {
    const t = world();
    for (let i = 0; i < 3; i++) await take(t, { now: T0 });
    expect(await take(t, { now: T0 - HOUR })).toEqual({ ok: false, retryAfterMs: limit.refillEveryMs });
    const [bucket] = await buckets(t);
    expect(bucket!.tokens).toBe(0);
    expect(bucket!.updatedAt).toBe(T0);
  });

  it("a take granted while the clock is behind keeps the later time, so it cannot earn back refill it never waited for", async () => {
    const t = world();
    await take(t, { now: T0 });
    await take(t, { now: T0 });
    expect(await take(t, { now: T0 - HOUR })).toEqual({ ok: true, remaining: 0 });
    expect((await buckets(t))[0]!.updatedAt).toBe(T0);
    // Back at T0 no time has passed since the bucket's last take: still empty.
    expect(await take(t, { now: T0 })).toEqual({ ok: false, retryAfterMs: limit.refillEveryMs });
  });

  it("keeps one bucket per use and subject, keyed by a hash that holds neither", async () => {
    const t = world();
    const subjects = ["someone@example.com", "SOMEONE@example.com", "user_abc123"];
    for (const subject of subjects) {
      for (const use of ["public.support", "public.report"]) {
        for (let i = 0; i < 3; i++) expect((await take(t, { use, subject, now: T0 })).ok).toBe(true);
        expect((await take(t, { use, subject, now: T0 })).ok).toBe(false);
      }
    }
    const rows = await buckets(t);
    expect(rows.length).toBe(6);
    for (const row of rows) {
      expect(row.key).toMatch(/^[0-9a-f]{64}$/);
      expect(Object.keys(row).sort()).toEqual(["_creationTime", "_id", "key", "tokens", "updatedAt"]);
    }
    const stored = JSON.stringify(rows);
    for (const text of [...subjects, "public.support", "public.report", "example.com"]) expect(stored).not.toContain(text);
    // The use and the subject are kept apart in the hash, so ("a.b", "c.d") and ("a.b.c", "d") are two buckets.
    for (let i = 0; i < 3; i++) await take(t, { use: "a.b", subject: "c.d", now: T0 });
    expect((await take(t, { use: "a.b.c", subject: "d", now: T0 })).ok).toBe(true);
    expect((await buckets(t)).length).toBe(8);
  });

  it("depends only on the use and the subject: a candidate's and a recruiter's subjects get the same limit", async () => {
    const t = world();
    const ids = await t.run(async (ctx) => ({
      candidate: await ctx.db.insert("users", { role: "candidate", createdAt: 1 }),
      recruiter: await ctx.db.insert("users", { role: "recruiter", createdAt: 1 }),
    }));
    const pattern = async (subject: string) => {
      const results = [];
      for (let i = 0; i < 5; i++) results.push((await take(t, { subject, now: T0 })).ok);
      return results;
    };
    expect(await pattern(ids.candidate)).toEqual(await pattern(ids.recruiter));
    // The module reads and writes only its own table, so it cannot look anyone up.
    const code = readFileSync(new URL("./rateLimit.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect([...code.matchAll(/query\("([^"]+)"\)/g)].map((m) => m[1])).toEqual(["rateBuckets"]);
    expect([...code.matchAll(/insert\("([^"]+)"/g)].map((m) => m[1])).toEqual(["rateBuckets"]);
    expect(code).not.toMatch(/\.get\(|candidateSettings|users|memberships|role/);
  });
});

describe("(RL1) a limited request gets a plain message, never a silent drop", () => {
  it("rateLimitedError says when to try again, in plain words", () => {
    expect(rateLimitedError(1)).toEqual({ code: "rate_limited", retryAfterSeconds: 1, message: "Too many attempts. Try again in a minute." });
    expect(rateLimitedError(59_000).message).toBe("Too many attempts. Try again in a minute.");
    expect(rateLimitedError(60_000)).toEqual({ code: "rate_limited", retryAfterSeconds: 60, message: "Too many attempts. Try again in a minute." });
    expect(rateLimitedError(60_001).message).toBe("Too many attempts. Try again in about 2 minutes.");
    expect(rateLimitedError(20 * 60_000).message).toBe("Too many attempts. Try again in about 20 minutes.");
    expect(rateLimitedError(90 * 60_000).message).toBe("Too many attempts. Try again in about 90 minutes.");
    expect(rateLimitedError(90 * 60_000 + 1).message).toBe("Too many attempts. Try again in about 2 hours.");
    expect(rateLimitedError(5 * HOUR).message).toBe("Too many attempts. Try again in about 5 hours.");
    expect(rateLimitedError(5 * HOUR + 1).retryAfterSeconds).toBe(5 * 3600 + 1);
  });

  it("enforceLimit throws rate_limited with the message once the bucket is empty, and lets earlier requests through", async () => {
    const t = world();
    const enforce = () => t.run((ctx) => enforceLimit(ctx, { use: "public.support", subject: "s", limit, now: T0 }));
    for (let i = 0; i < 3; i++) await enforce();
    const refused = await enforce().then(
      () => null,
      (error: unknown) => (error as { data?: unknown }).data,
    );
    expect(refused).toEqual({ code: "rate_limited", retryAfterSeconds: 1200, message: "Too many attempts. Try again in about 20 minutes." });
  });
});

describe("(RL1) limits hold under concurrency", () => {
  afterEach(() => vi.unstubAllEnvs());
  const local = () => {
    vi.stubEnv("TRUTHBOARD_RATE_LIMIT_SMOKE", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  };

  it("many takes at once from one bucket grant exactly its capacity", async () => {
    local();
    const t = world();
    const results = await Promise.all(Array.from({ length: 12 }, () => t.mutation(internal.authz.rateLimitSmoke.take, { subject: "burst", capacity: 5 })));
    expect(results.filter(Boolean).length).toBe(5);
    const burst = await t.action(internal.authz.rateLimitSmoke.burst, { subject: "burst-2", capacity: 4, attempts: 10 });
    expect(burst).toEqual({ granted: 4, refused: 6, failed: 0, afterwards: false });
  });

  it("the concurrency check runs only on a local deployment that opts in, with no real issuer", async () => {
    const env = { TRUTHBOARD_RATE_LIMIT_SMOKE: "1", CONVEX_CLOUD_URL: "http://127.0.0.1:3210" };
    expect(rateLimitSmokeEnabled(env)).toBe(true);
    for (const bad of [
      {},
      { ...env, TRUTHBOARD_RATE_LIMIT_SMOKE: "true" },
      { ...env, CONVEX_CLOUD_URL: "https://happy-animal-123.convex.cloud" },
      { ...env, CONVEX_CLOUD_URL: undefined },
      { ...env, [REAL_ISSUER_ENV]: "https://issuer.example.com" },
    ]) {
      expect(rateLimitSmokeEnabled(bad), JSON.stringify(bad)).toBe(false);
    }
    const t = world();
    expect(await outcome(t.mutation(internal.authz.rateLimitSmoke.take, { subject: "x", capacity: 1 }))).toBe("rate_limit_smoke_disabled");
    expect(await outcome(t.action(internal.authz.rateLimitSmoke.burst, { subject: "x", capacity: 1, attempts: 2 }))).toBe("rate_limit_smoke_disabled");
    // The burst checks the gate itself, before anything else.
    expect(await outcome(t.action(internal.authz.rateLimitSmoke.burst, { subject: "x", capacity: 1, attempts: 0 }))).toBe("rate_limit_smoke_disabled");
    expect(await buckets(t)).toEqual([]);
  });

  it("the concurrency functions are internal", async () => {
    const smoke = await import("./rateLimitSmoke");
    for (const fn of [smoke.take, smoke.burst] as unknown as { isInternal?: boolean; isPublic?: boolean }[]) {
      expect(fn.isInternal).toBe(true);
      expect(fn.isPublic).not.toBe(true);
    }
  });
});
