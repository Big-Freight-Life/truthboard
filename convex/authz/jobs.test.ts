import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import crons from "../crons";
import schema from "../schema";
import { modules } from "../test.setup";
import * as jobs from "./jobs";
import { readFileSync } from "node:fs";
import { REAL_ISSUER_ENV } from "../identity/authProviders";
import { checkJobs, clip, ERROR_CODE, JOBS, LEASE_MS, MAX_REASON, MAX_STEPS, SCHEDULED_RUNS_KEEP_MS, SCHEDULED_RUNS_PRUNE_BATCH, registerTestJob, registry, type ActiveJob, type Job } from "./jobs";
import { jobSmokeEnabled, SMOKE_JOB, SMOKE_JOB_NAME, SMOKE_STEPS } from "./jobsSmoke";
import { takeTokens } from "./rateLimit";

const HOUR = 3_600_000;
// 2027-01-01T00:00:00Z: a whole hour, so slots line up with the clock.
const T0 = Date.UTC(2027, 0, 1);

/** Time travel: the clock every function sees (Date.now) is set by the test. */
const clock = {
  at(ms: number) {
    vi.setSystemTime(ms);
  },
};

const world = () => convexTest(schema, modules);
type T = ReturnType<typeof world>;
const runs = (t: T) => t.run((ctx) => ctx.db.query("scheduledRuns").collect());
const audit = (t: T) => t.run((ctx) => ctx.db.query("auditLog").collect());
const buckets = (t: T) => t.run((ctx) => ctx.db.query("rateBuckets").collect());
const tick = (t: T, job: string) => t.action(internal.authz.jobs.tick, { job });
const outcome = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (error: unknown) => {
      const data = (error as { data?: unknown }).data;
      return typeof data === "string" ? data : String(error);
    },
  );

/** Registers a job for one test only, through the runner's test-only hook. */
const withJob = (name: string, job: Job): (() => void) => registerTestJob(name, job);

/** A test job that counts its acts in companies' revealQuota, `perStep` per step, `steps` steps per run. */
function countingJob(company: () => string, opts: { steps?: number; maxSteps?: number; fail?: () => boolean } = {}): ActiveJob {
  let left = 0;
  return {
    status: "active",
    description: "TEST: counts its acts",
    everyMs: HOUR,
    maxSteps: opts.maxSteps ?? 10,
    step: async (ctx) => {
      if (opts.fail?.()) throw new Error("boom");
      if (left === 0) left = opts.steps ?? 1;
      const id = ctx.db.normalizeId("companies", company())!;
      const row = (await ctx.db.get(id))!;
      await ctx.db.patch(id, { revealQuota: row.revealQuota + 1 });
      left -= 1;
      return { changed: 1, more: left > 0 };
    },
  };
}

const addCompany = (t: T) =>
  t.run((ctx) => ctx.db.insert("companies", { name: "Acme", nameKey: "acme", website: "https://acme.example", domainVerified: true, status: "approved", revealQuota: 0 }));
const acts = (t: T, id: string) => t.run(async (ctx) => (await ctx.db.get(ctx.db.normalizeId("companies", id)!))!.revealQuota);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock.at(T0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("(JOB1) the job table", () => {
  it("registers only jobs whose targets exist: the bucket sweep, the orphan-file sweep (FS1), and the purge blocked on S6", () => {
    expect(() => checkJobs(JOBS)).not.toThrow();
    expect(Object.keys(JOBS).sort()).toEqual(["archive.purge", "rate-limit.sweep", "reveal-usage.prune", "scheduled-runs.prune", "storage.orphan-sweep"]);
    expect(JOBS["rate-limit.sweep"]).toMatchObject({ status: "active", everyMs: HOUR });
    expect(JOBS["archive.purge"]).toEqual({ status: "blocked", description: expect.any(String), blockedOn: "S6" });
  });

  it("the job table is frozen; tests add jobs only through a hook that refuses outside vitest and never replaces a real job", () => {
    expect(Object.isFrozen(JOBS)).toBe(true);
    expect(() => {
      (JOBS as Record<string, Job>)["evil.job"] = JOBS["rate-limit.sweep"]!;
    }).toThrow();
    expect(Object.keys(JOBS)).not.toContain("evil.job");
    expect(() => registerTestJob("rate-limit.sweep", JOBS["archive.purge"]!)).toThrow("job_test_hook_refused");
    vi.stubEnv("VITEST", "");
    expect(() => registerTestJob("test.outside", JOBS["rate-limit.sweep"]!)).toThrow("job_test_hook_refused");
    vi.unstubAllEnvs();
    const done = registerTestJob("test.inside", JOBS["rate-limit.sweep"]!);
    expect(Object.keys(registry({}))).toContain("test.inside");
    done();
    expect(Object.keys(registry({})).sort()).toEqual(["archive.purge", "rate-limit.sweep", "reveal-usage.prune", "scheduled-runs.prune", "storage.orphan-sweep"]);
  });

  it("an audit reason is clipped to the audit field limit, and kept whole when it fits", () => {
    expect(clip("x".repeat(MAX_REASON))).toBe("x".repeat(MAX_REASON));
    expect(clip("x".repeat(MAX_REASON + 40))).toBe("x".repeat(MAX_REASON));
    expect(clip("short")).toBe("short");
  });

  it("the runner's numbers are as documented", () => {
    expect(LEASE_MS).toBe(30 * 60_000);
    expect(MAX_STEPS).toBe(100);
    expect(MAX_REASON).toBe(128);
    expect(JOBS["rate-limit.sweep"]).toMatchObject({ everyMs: HOUR, maxSteps: 50 });
    expect(ERROR_CODE.test("a" + "b".repeat(31))).toBe(true);
    expect(ERROR_CODE.test("a" + "b".repeat(32))).toBe(false);
  });

  it("refuses a malformed job", () => {
    const good = JOBS["rate-limit.sweep"] as ActiveJob;
    for (const name of ["sweep", "Rate.sweep", "rate.", "rate sweep.x"]) expect(() => checkJobs({ [name]: good }), name).toThrow("job_invalid");
    for (const everyMs of [0, 59_999, 1.5 * HOUR + 0.5, Number.NaN]) expect(() => checkJobs({ "a.b": { ...good, everyMs } }), String(everyMs)).toThrow("job_invalid");
    for (const maxSteps of [0, MAX_STEPS + 1, 2.5]) expect(() => checkJobs({ "a.b": { ...good, maxSteps } }), String(maxSteps)).toThrow("job_invalid");
    expect(() => checkJobs({ "a.b": { status: "blocked", description: "x", blockedOn: "" } })).toThrow("job_invalid");
    expect(() => checkJobs({ "a.b": { ...good, everyMs: 60_000, maxSteps: MAX_STEPS } })).not.toThrow();
  });

  it("crons.ts schedules every active job once, and never a blocked one", () => {
    const scheduled = Object.values((crons as unknown as { crons: Record<string, { args: { job: string }[] }> }).crons).map((c) => c.args[0]!.job);
    const active = Object.entries(JOBS).filter(([, job]) => job.status === "active").map(([name]) => name);
    expect(scheduled.sort()).toEqual(active.sort());
    expect(scheduled).not.toContain("archive.purge");
  });

  it("every job function is internal", () => {
    for (const name of ["claim", "step", "finish", "fail", "tick", "catchUp"] as const) {
      const fn = jobs[name] as unknown as { isInternal?: boolean; isPublic?: boolean };
      expect(fn.isInternal, name).toBe(true);
      expect(fn.isPublic, name).not.toBe(true);
    }
  });
});

describe("(JOB1) the runner", () => {
  it("the bucket sweep runs in steps until nothing is left, records the run and writes one audit entry", async () => {
    const t = world();
    // 120 buckets, full again by now; the sweep deletes 100 a step.
    await t.run(async (ctx) => {
      for (let i = 0; i < 120; i++) await takeTokens(ctx, { use: "public.support", subject: `s${i}`, limit: { capacity: 3, refillEveryMs: 1000 }, now: T0 - HOUR });
    });
    // One still refilling: kept.
    await t.run((ctx) => takeTokens(ctx, { use: "public.support", subject: "busy", limit: { capacity: 3, refillEveryMs: HOUR }, cost: 3, now: T0 }));
    clock.at(T0 + 23 * 60_000);
    expect(await tick(t, "rate-limit.sweep")).toEqual({ ran: true, steps: 2, more: false });
    expect((await buckets(t)).length).toBe(1);
    const [run] = await runs(t);
    expect(run).toMatchObject({ job: "rate-limit.sweep", key: "2027-01-01T00:00:00.000Z", slotAt: T0, ranAt: T0 + 23 * 60_000, status: "done", attempts: 1, steps: 2, changed: 120, more: false, missed: 0, error: null });
    const entries = await audit(t);
    expect(entries.map((e) => [e.actorId, e.action, e.targetKind, e.targetId, e.reason])).toEqual([
      ["system", "job.run", "job", "rate-limit.sweep", "slot 2027-01-01T00:00:00.000Z; attempt 1; steps 2; changed 120; more false; missed 0"],
    ]);
  });

  it("a second tick in the same period does nothing: no step, no row change, no audit entry", async () => {
    const t = world();
    const company = await addCompany(t);
    const done = withJob("test.count", countingJob(() => company));
    try {
      expect(await tick(t, "test.count")).toMatchObject({ ran: true });
      const mine = async () => (await runs(t)).filter((r) => r.job === "test.count");
      const before = await mine();
      clock.at(T0 + 59 * 60_000);
      expect(await tick(t, "test.count")).toEqual({ ran: false, steps: 0, more: false });
      expect(await t.action(internal.authz.jobs.catchUp, {})).toContainEqual({ job: "test.count", ran: false });
      expect(await mine()).toEqual(before);
      expect(await acts(t, company)).toBe(1);
      expect((await audit(t)).filter((e) => e.targetId === "test.count").length).toBe(1);
    } finally {
      done();
    }
  });

  it("concurrent ticks act once (convex-test runs mutations one at a time, so this checks the claim logic only; Convex's OCC on the claim is the real guarantee, checked on the local backend by scripts/ci/job-concurrency.sh)", async () => {
    const t = world();
    const company = await addCompany(t);
    const done = withJob("test.count", countingJob(() => company));
    try {
      const results = await Promise.all([tick(t, "test.count"), tick(t, "test.count"), tick(t, "test.count")]);
      expect(results.filter((r) => r.ran).length).toBe(1);
      expect(await acts(t, company)).toBe(1);
      expect((await runs(t)).length).toBe(1);
    } finally {
      done();
    }
  });

  it("the next period runs again, under its own key", async () => {
    const t = world();
    const company = await addCompany(t);
    const done = withJob("test.count", countingJob(() => company));
    try {
      await tick(t, "test.count");
      clock.at(T0 + HOUR);
      expect(await tick(t, "test.count")).toMatchObject({ ran: true });
      expect((await runs(t)).map((r) => [r.key, r.missed])).toEqual([["2027-01-01T00:00:00.000Z", 0], ["2027-01-01T01:00:00.000Z", 0]]);
      expect(await acts(t, company)).toBe(2);
    } finally {
      done();
    }
  });

  it("catches up after the scheduler was down: the first run covers the gap and records the missed periods", async () => {
    const t = world();
    // Buckets that fill up again at different times while nothing runs.
    await t.run(async (ctx) => {
      for (let i = 0; i < 5; i++) await takeTokens(ctx, { use: "public.support", subject: `s${i}`, limit: { capacity: 1, refillEveryMs: (i + 1) * HOUR }, now: T0 });
    });
    expect(await tick(t, "rate-limit.sweep")).toMatchObject({ ran: true });
    expect((await buckets(t)).length).toBe(5);
    // Down for four hours: the 01:00 to 04:00 runs never happen. The 05:10 run deletes everything full by then.
    // (An older run at 23:00 the day before: the gap counts from the latest run, not the oldest.)
    await t.run((ctx) => ctx.db.insert("scheduledRuns", { job: "rate-limit.sweep", key: "2026-12-31T23:00:00.000Z", slotAt: T0 - HOUR, ranAt: T0 - HOUR, status: "done", attempts: 1, finishedAt: T0 - HOUR, steps: 1, changed: 0, more: false, missed: 0, error: null }));
    clock.at(T0 + 5 * HOUR + 10 * 60_000);
    expect(await tick(t, "rate-limit.sweep")).toMatchObject({ ran: true });
    expect(await buckets(t)).toEqual([]);
    const latest = (await runs(t)).find((r) => r.slotAt === T0 + 5 * HOUR)!;
    expect(latest).toMatchObject({ key: "2027-01-01T05:00:00.000Z", missed: 4, changed: 5 });
    expect((await audit(t)).at(-1)!.reason).toContain("missed 4");
  });

  it("caps the steps of a run; what is left waits for the next period", async () => {
    const t = world();
    const company = await addCompany(t);
    const done = withJob("test.count", countingJob(() => company, { steps: 7, maxSteps: 3 }));
    try {
      expect(await tick(t, "test.count")).toEqual({ ran: true, steps: 3, more: true });
      expect((await runs(t))[0]).toMatchObject({ status: "done", steps: 3, changed: 3, more: true });
      clock.at(T0 + HOUR);
      expect(await tick(t, "test.count")).toEqual({ ran: true, steps: 3, more: true });
      expect(await acts(t, company)).toBe(6);
    } finally {
      done();
    }
  });

  it("a failed run is recorded with its error code and an audit entry, and may run again in the same period", async () => {
    const t = world();
    const company = await addCompany(t);
    let broken = true;
    const done = withJob("test.count", countingJob(() => company, { fail: () => broken }));
    try {
      expect(await outcome(tick(t, "test.count"))).toContain("boom");
      expect((await runs(t))[0]).toMatchObject({ status: "failed", attempts: 1, steps: 0, error: "error" });
      expect((await audit(t)).map((e) => [e.action, e.reason])).toEqual([["job.failed", "slot 2027-01-01T00:00:00.000Z; attempt 1; steps 0; changed 0; error error"]]);
      broken = false;
      expect(await tick(t, "test.count")).toMatchObject({ ran: true });
      expect((await runs(t))[0]).toMatchObject({ status: "done", attempts: 2, error: null });
      expect(await acts(t, company)).toBe(1);
      // Done now: never again this period.
      expect(await tick(t, "test.count")).toMatchObject({ ran: false });
    } finally {
      done();
    }
  });

  it("a run whose runner died is claimed again only after its lease, and the old runner's steps are refused", async () => {
    const t = world();
    const company = await addCompany(t);
    const done = withJob("test.count", countingJob(() => company));
    try {
      const first = (await t.mutation(internal.authz.jobs.claim, { job: "test.count" }))!;
      expect(first).toMatchObject({ attempt: 1, asOf: T0 });
      clock.at(T0 + LEASE_MS - 1);
      expect(await t.mutation(internal.authz.jobs.claim, { job: "test.count" })).toBeNull();
      clock.at(T0 + LEASE_MS);
      expect(await tick(t, "test.count")).toMatchObject({ ran: true });
      expect((await runs(t))[0]).toMatchObject({ status: "done", attempts: 2 });
      for (const call of [
        t.mutation(internal.authz.jobs.step, { runId: first.runId, attempt: 1 }),
        t.mutation(internal.authz.jobs.finish, { runId: first.runId, attempt: 1 }),
      ]) expect(await outcome(call)).toBe("job_run_superseded");
      // A stale runner's failure report changes nothing.
      await t.mutation(internal.authz.jobs.fail, { runId: first.runId, attempt: 1, error: "late" });
      expect((await runs(t))[0]).toMatchObject({ status: "done", attempts: 2, error: null });
      expect(await acts(t, company)).toBe(1);
    } finally {
      done();
    }
  });

  it("while a reclaimed run is in progress, the old runner's steps and finish are refused", async () => {
    const t = world();
    const company = await addCompany(t);
    const done = withJob("test.count", countingJob(() => company));
    try {
      const first = (await t.mutation(internal.authz.jobs.claim, { job: "test.count" }))!;
      clock.at(T0 + LEASE_MS);
      const second = (await t.mutation(internal.authz.jobs.claim, { job: "test.count" }))!;
      expect(second).toMatchObject({ runId: first.runId, attempt: 2 });
      for (const call of [
        t.mutation(internal.authz.jobs.step, { runId: first.runId, attempt: 1 }),
        t.mutation(internal.authz.jobs.finish, { runId: first.runId, attempt: 1 }),
      ]) expect(await outcome(call)).toBe("job_run_superseded");
      await t.mutation(internal.authz.jobs.fail, { runId: first.runId, attempt: 1, error: "late" });
      expect((await runs(t))[0]).toMatchObject({ status: "running", attempts: 2, error: null });
      await t.mutation(internal.authz.jobs.step, { runId: second.runId, attempt: 2 });
      await t.mutation(internal.authz.jobs.finish, { runId: second.runId, attempt: 2 });
      expect(await acts(t, company)).toBe(1);
    } finally {
      done();
    }
  });

  it("a run that crashed mid-way is reclaimed after its lease and finishes the work once, counting every attempt's steps", async () => {
    const t = world();
    const company = await addCompany(t);
    // Two units of work on one target, recorded on the target itself, so a step after a crash picks up where it was.
    const done = withJob("test.work", {
      status: "active", description: "TEST", everyMs: HOUR, maxSteps: 5,
      step: async (ctx, { steps }) => {
        const id = ctx.db.normalizeId("companies", company)!;
        const row = (await ctx.db.get(id))!;
        if (row.revealQuota >= 2) return { changed: 0, more: false };
        await ctx.db.patch(id, { revealQuota: row.revealQuota + 1 });
        return { changed: 1, more: row.revealQuota + 1 < 2 && steps < 10 };
      },
    });
    try {
      const first = (await t.mutation(internal.authz.jobs.claim, { job: "test.work" }))!;
      expect(await t.mutation(internal.authz.jobs.step, { runId: first.runId, attempt: 1 })).toEqual({ more: true });
      // The runner dies here. After the lease, the next tick takes the run over and finishes it.
      clock.at(T0 + LEASE_MS);
      expect(await tick(t, "test.work")).toEqual({ ran: true, steps: 1, more: false });
      expect(await acts(t, company)).toBe(2);
      const [run] = await runs(t);
      expect(run).toMatchObject({ status: "done", attempts: 2, steps: 2, changed: 2 });
      expect((await audit(t)).map((e) => e.reason)).toEqual(["slot 2027-01-01T00:00:00.000Z; attempt 2; steps 2; changed 2; more false; missed 0"]);
      // Nothing left to do: no further act in this period or the next.
      expect(await tick(t, "test.work")).toMatchObject({ ran: false });
      clock.at(T0 + HOUR);
      await tick(t, "test.work");
      expect(await acts(t, company)).toBe(2);
    } finally {
      done();
    }
  });

  it("a done run takes no more steps and is never finished twice", async () => {
    const t = world();
    const company = await addCompany(t);
    const done = withJob("test.count", countingJob(() => company));
    try {
      const { runId, attempt } = (await t.mutation(internal.authz.jobs.claim, { job: "test.count" }))!;
      await t.mutation(internal.authz.jobs.step, { runId, attempt });
      await t.mutation(internal.authz.jobs.finish, { runId, attempt });
      for (const call of [t.mutation(internal.authz.jobs.step, { runId, attempt }), t.mutation(internal.authz.jobs.finish, { runId, attempt })]) {
        expect(await outcome(call)).toBe("job_run_superseded");
      }
      expect(await acts(t, company)).toBe(1);
      expect((await audit(t)).length).toBe(1);
    } finally {
      done();
    }
  });

  it("every step acts as of the run's claim time, however late it runs", async () => {
    const t = world();
    const seen: number[] = [];
    const done = withJob("test.asof", {
      status: "active", description: "TEST", everyMs: HOUR, maxSteps: 3,
      step: async (_ctx, { asOf }) => {
        seen.push(asOf);
        return { changed: 0, more: seen.length < 2 };
      },
    });
    try {
      const { runId, attempt } = (await t.mutation(internal.authz.jobs.claim, { job: "test.asof" }))!;
      clock.at(T0 + 10 * 60_000);
      await t.mutation(internal.authz.jobs.step, { runId, attempt });
      clock.at(T0 + 20 * 60_000);
      await t.mutation(internal.authz.jobs.step, { runId, attempt });
      expect(seen).toEqual([T0, T0]);
    } finally {
      done();
    }
  });

  it("refuses a step result that is not whole counts", async () => {
    const t = world();
    for (const result of [{ changed: -1, more: false }, { changed: 1.5, more: false }, { changed: 1, more: "no" }, null]) {
      const done = withJob("test.bad", { status: "active", description: "TEST", everyMs: HOUR, maxSteps: 1, step: async () => result as never });
      try {
        expect(await outcome(tick(t, "test.bad")), JSON.stringify(result)).toBe("job_bad_result");
      } finally {
        done();
      }
      clock.at(Date.now() + HOUR);
    }
  });

  it("an error code in the record and audit entry is a short code, never the error's text", async () => {
    const t = world();
    for (const error of [new Error("candidate jane@example.com not found"), new ConvexError("candidate jane@example.com"), new ConvexError("Jane"), new ConvexError({ name: "jane" })]) {
      const done = withJob("test.secret", {
        status: "active", description: "TEST", everyMs: HOUR, maxSteps: 1,
        step: async () => {
          throw error;
        },
      });
      try {
        await outcome(tick(t, "test.secret"));
      } finally {
        done();
      }
      expect((await runs(t)).at(-1)!.error).toBe("error");
      clock.at(Date.now() + HOUR);
    }
    expect(JSON.stringify(await runs(t)) + JSON.stringify(await audit(t))).not.toMatch(/jane/i);
    // A code too long for the record (and the audit entry's 128 characters) is recorded as "error", and the failure is
    // still recorded with its audit entry rather than rolled back.
    const long = withJob("test.long", { status: "active", description: "TEST", everyMs: HOUR, maxSteps: 1, step: async () => { throw new ConvexError("a" + "b".repeat(60)); } });
    try {
      await outcome(tick(t, "test.long"));
      const run = (await runs(t)).find((r) => r.job === "test.long")!;
      expect(run).toMatchObject({ status: "failed", error: "error" });
      const entry = (await audit(t)).filter((e) => e.targetId === "test.long");
      expect(entry.map((e) => e.action)).toEqual(["job.failed"]);
      expect(entry[0]!.reason!.length).toBeLessThanOrEqual(MAX_REASON);
    } finally {
      long();
    }
    // The longest failure reason the runner can write (largest counts, a 32-character code) fits whole, unclipped.
    const big = withJob("test.big", {
      status: "active", description: "TEST", everyMs: HOUR, maxSteps: 2,
      step: async (_ctx, { steps }) => {
        if (steps > 0) throw new ConvexError("a" + "b".repeat(31));
        return { changed: Number.MAX_VALUE, more: true };
      },
    });
    try {
      expect(await outcome(tick(t, "test.big"))).toBe("a" + "b".repeat(31));
      const [entry] = (await audit(t)).filter((e) => e.targetId === "test.big");
      expect(entry!.reason).toBe(`slot ${new Date(Math.floor(Date.now() / HOUR) * HOUR).toISOString()}; attempt 1; steps 1; changed ${Number.MAX_VALUE}; error a${"b".repeat(31)}`);
      expect(entry!.reason!.length).toBeLessThanOrEqual(MAX_REASON);
    } finally {
      big();
    }
    // A ConvexError's own code is kept.
    const done = withJob("test.coded", { status: "active", description: "TEST", everyMs: HOUR, maxSteps: 1, step: async () => { throw new ConvexError("target_missing"); } });
    try {
      expect(await outcome(tick(t, "test.coded"))).toBe("target_missing");
      expect((await runs(t)).at(-1)!.error).toBe("target_missing");
    } finally {
      done();
    }
  });
});

describe("(JOB1) the real-backend concurrency check", () => {
  const local = () => {
    vi.stubEnv("TRUTHBOARD_JOB_SMOKE", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  };

  it("the smoke job is registered only on a local deployment that opts in, with no real issuer", async () => {
    const env = { TRUTHBOARD_JOB_SMOKE: "1", CONVEX_CLOUD_URL: "http://127.0.0.1:3210" };
    expect(jobSmokeEnabled(env)).toBe(true);
    expect(registry(env)[SMOKE_JOB_NAME]).toBe(SMOKE_JOB);
    for (const bad of [
      {},
      { ...env, TRUTHBOARD_JOB_SMOKE: "true" },
      { ...env, CONVEX_CLOUD_URL: "https://happy-animal-123.convex.cloud" },
      { ...env, CONVEX_CLOUD_URL: undefined },
      { ...env, [REAL_ISSUER_ENV]: "https://issuer.example.com" },
    ]) {
      expect(jobSmokeEnabled(bad), JSON.stringify(bad)).toBe(false);
      expect(Object.keys(registry(bad)), JSON.stringify(bad)).not.toContain(SMOKE_JOB_NAME);
    }
    const t = world();
    expect(await outcome(tick(t, SMOKE_JOB_NAME))).toBe("job_unknown");
    for (const call of [
      t.mutation(internal.authz.jobsSmoke.reset, {}),
      t.query(internal.authz.jobsSmoke.runs, {}),
      t.action(internal.authz.jobsSmoke.burst, { ticks: 1 }),
    ]) expect(await outcome(call)).toBe("job_smoke_disabled");
  });

  it("a burst runs the smoke job once with exactly its steps (sequentially here; scripts/ci/job-concurrency.sh runs it on the real backend)", async () => {
    local();
    const t = world();
    const result = await t.action(internal.authz.jobsSmoke.burst, { ticks: 5 });
    expect(result).toEqual({ ran: 1, skipped: 4, failed: 0, runs: [{ key: "2027-01-01T00:00:00.000Z", status: "done", attempts: 1, steps: SMOKE_STEPS, changed: SMOKE_STEPS }] });
    // A second burst in the same hour starts over, not as already done.
    expect((await t.action(internal.authz.jobsSmoke.burst, { ticks: 2 })).ran).toBe(1);
    for (const ticks of [1, 51, 2.5]) expect(await outcome(t.action(internal.authz.jobsSmoke.burst, { ticks })), String(ticks)).toBe("job_smoke_ticks");
    const script = readFileSync(new URL("../../scripts/ci/job-concurrency.sh", import.meta.url), "utf8");
    expect(/^steps=(\d+)/m.exec(script)?.[1]).toBe(String(SMOKE_STEPS));
  });

  it("the smoke functions are internal", async () => {
    const smoke = await import("./jobsSmoke");
    for (const fn of [smoke.reset, smoke.runs, smoke.burst] as unknown as { isInternal?: boolean; isPublic?: boolean }[]) {
      expect(fn.isInternal).toBe(true);
      expect(fn.isPublic).not.toBe(true);
    }
  });
});

describe("(JOB1) a blocked job refuses to run", () => {
  it("the purge refuses until S6 lands: no run row, no audit entry, nothing touched", async () => {
    const t = world();
    const before = await t.run(async (ctx) => ({ companies: await ctx.db.query("companies").collect(), users: await ctx.db.query("users").collect() }));
    expect(await outcome(tick(t, "archive.purge"))).toBe("job_blocked");
    expect(await outcome(t.mutation(internal.authz.jobs.claim, { job: "archive.purge" }))).toBe("job_blocked");
    expect(await runs(t)).toEqual([]);
    expect(await audit(t)).toEqual([]);
    expect(await t.run(async (ctx) => ({ companies: await ctx.db.query("companies").collect(), users: await ctx.db.query("users").collect() }))).toEqual(before);
    // Catch-up runs every active job and skips the blocked one.
    const caught = await t.action(internal.authz.jobs.catchUp, {}).catch((error: unknown) => error);
    expect(Array.isArray(caught), String(caught)).toBe(true);
    if (!Array.isArray(caught)) return;
    expect(caught.map((c) => c.job)).not.toContain("archive.purge");
    expect(caught).toContainEqual({ job: "rate-limit.sweep", ran: true });
  });

  it("an unknown job is refused", async () => {
    const t = world();
    for (const name of ["nothing.here", "toString", "constructor", "__proto__"]) expect(await outcome(tick(t, name)), name).toBe("job_unknown");
    expect(await runs(t)).toEqual([]);
  });
});

describe("(JOB1 retention) pruning run records", () => {
  const DAY = 24 * HOUR;
  type RunRow = { job: string; slotAt: number; status?: "running" | "done" | "failed"; ranAt?: number };
  const addRuns = (t: T, rows: RunRow[]) =>
    t.run(async (ctx) => {
      for (const r of rows) {
        await ctx.db.insert("scheduledRuns", {
          job: r.job, key: new Date(r.slotAt).toISOString(), slotAt: r.slotAt, ranAt: r.ranAt ?? r.slotAt, status: r.status ?? "done",
          attempts: 1, finishedAt: r.status === "running" ? null : r.slotAt, steps: 1, changed: 0, more: false, missed: 0, error: null,
        });
      }
    });
  const keys = async (t: T, job: string) => (await runs(t)).filter((r) => r.job === job).map((r) => r.slotAt - T0).sort((a, b) => a - b);

  it("runs daily, and keeps 90 days", () => {
    expect(SCHEDULED_RUNS_KEEP_MS).toBe(90 * DAY);
    // A step's batch stays well inside one transaction's limits.
    expect(SCHEDULED_RUNS_PRUNE_BATCH).toBe(200);
    expect(JOBS["scheduled-runs.prune"]).toMatchObject({ status: "active", everyMs: DAY });
    expect(JOBS["reveal-usage.prune"]).toMatchObject({ status: "active", everyMs: DAY });
  });

  it("deletes records older than 90 days, keeping each job's newest record and anything newer", async () => {
    const t = world();
    await addRuns(t, [
      { job: "test.a", slotAt: T0 - 120 * DAY }, { job: "test.a", slotAt: T0 - 91 * DAY, status: "failed" }, { job: "test.a", slotAt: T0 - 89 * DAY }, { job: "test.a", slotAt: T0 - 10 * DAY },
      { job: "test.b", slotAt: T0 - 200 * DAY }, { job: "test.b", slotAt: T0 - 150 * DAY },
      // A removed job's last record is still its newest: kept.
      { job: "test.gone", slotAt: T0 - 300 * DAY },
    ]);
    expect(await tick(t, "scheduled-runs.prune")).toEqual({ ran: true, steps: 1, more: false });
    expect(await keys(t, "test.a")).toEqual([-89 * DAY, -10 * DAY]);
    expect(await keys(t, "test.b")).toEqual([-150 * DAY]);
    expect(await keys(t, "test.gone")).toEqual([-300 * DAY]);
    const own = (await runs(t)).find((r) => r.job === "scheduled-runs.prune");
    expect(own).toMatchObject({ status: "done", changed: 3, steps: 1 });
    expect((await audit(t)).map((e) => [e.action, e.targetId, e.reason])).toEqual([
      ["job.run", "scheduled-runs.prune", "slot 2027-01-01T00:00:00.000Z; attempt 1; steps 1; changed 3; more false; missed 0"],
    ]);
  });

  it("never deletes a run in progress; an abandoned one (its lease long over) goes like any old record", async () => {
    const t = world();
    await addRuns(t, [
      { job: "test.a", slotAt: T0 - 100 * DAY, status: "running", ranAt: T0 - 100 * DAY },
      { job: "test.a", slotAt: T0 - 95 * DAY, status: "running", ranAt: T0 - LEASE_MS / 2 },
      { job: "test.a", slotAt: T0 - DAY },
    ]);
    await tick(t, "scheduled-runs.prune");
    expect(await keys(t, "test.a")).toEqual([-95 * DAY, -DAY]);
  });

  it("never lets a run repeat or changes the missed count: the next run reads the newest record, which is kept", async () => {
    const t = world();
    const company = await addCompany(t);
    const done = withJob("test.count", countingJob(() => company));
    try {
      await tick(t, "test.count");
      clock.at(T0 + HOUR);
      await tick(t, "test.count");
      clock.at(T0 + 92 * DAY);
      await tick(t, "scheduled-runs.prune");
      expect(await keys(t, "test.count")).toEqual([HOUR]);
      clock.at(T0 + 92 * DAY + 5 * 60_000);
      expect(await tick(t, "test.count")).toMatchObject({ ran: true });
      const latest = (await runs(t)).filter((r) => r.job === "test.count").sort((a, b) => b.slotAt - a.slotAt)[0]!;
      expect(latest).toMatchObject({ slotAt: T0 + 92 * DAY, missed: 92 * 24 - 2 });
      expect(await tick(t, "test.count")).toEqual({ ran: false, steps: 0, more: false });
      expect(await acts(t, company)).toBe(3);
    } finally {
      done();
    }
  });

  it("works in bounded batches, oldest first, within one run", async () => {
    const t = world();
    const n = SCHEDULED_RUNS_PRUNE_BATCH * 2 + 7;
    await addRuns(t, [...Array.from({ length: n }, (_, i) => ({ job: "test.old", slotAt: T0 - 400 * DAY + i * HOUR })), { job: "test.old", slotAt: T0 - DAY }]);
    expect(await tick(t, "scheduled-runs.prune")).toEqual({ ran: true, steps: 3, more: false });
    expect(await keys(t, "test.old")).toEqual([-DAY]);
    expect((await runs(t)).find((r) => r.job === "scheduled-runs.prune")).toMatchObject({ changed: n, steps: 3 });
  });

  it("the reveal-count prune runs as a job too, with one audit entry", async () => {
    const t = world();
    const company = await addCompany(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("revealUsage", { companyId: ctx.db.normalizeId("companies", company)!, day: "2026-10-01", used: 3, updatedAt: 0 });
      await ctx.db.insert("revealUsage", { companyId: ctx.db.normalizeId("companies", company)!, day: "2026-12-31", used: 3, updatedAt: 0 });
    });
    expect(await tick(t, "reveal-usage.prune")).toEqual({ ran: true, steps: 1, more: false });
    expect((await t.run((ctx) => ctx.db.query("revealUsage").collect())).map((r) => r.day)).toEqual(["2026-12-31"]);
    expect((await audit(t)).map((e) => [e.action, e.targetId])).toEqual([["job.run", "reveal-usage.prune"]]);
  });
});
