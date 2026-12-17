import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalAction, internalMutation, type MutationCtx } from "../_generated/server";
import { SMOKE_JOB, SMOKE_JOB_NAME, jobSmokeEnabled } from "./jobsSmoke";
import { appendAudit } from "./logs";
import { sweepFullBuckets } from "./rateLimit";
import { pruneRevealUsage } from "./revealLimit";
import { sweepOrphanFiles } from "./storageSweep";

/**
 * (JOB1) Scheduled jobs: one runner for every periodic job, over the protected `scheduledRuns` table.
 *
 * CONTRACT (published before the implementation):
 *  - A job runs once per period (its slot). A run is keyed by (job, slot start); claiming the key is a transaction, so
 *    two ticks in the same period (a cron retry, an operator's catch-up, concurrent calls) run it once. A done key is
 *    never run again: a re-run never double-acts.
 *  - A run is a sequence of steps, each its own transaction, until the job says there is no more or the run reaches
 *    its step cap (the rest waits for the next period). Every step of a run acts "as of" the run's claim time.
 *  - Catch-up: a job acts on everything due up to its run time, not only what fell in its own period, so the first run
 *    after the scheduler was down covers the gap. The run records how many periods were missed.
 *  - A failed run (a step threw) is recorded as failed with an error code and may be claimed again in the same period.
 *    A run whose runner died stays "running" until its lease expires, then may be claimed again; the old runner's
 *    later steps are refused (each step carries the attempt number it was claimed with). A reclaimed run keeps the
 *    steps and changes of earlier attempts (they committed), and the job is told how many steps the run has done, so
 *    the audit entry counts the whole run, and a job must pick up where the run left off (its acts are idempotent).
 *  - Every run that finishes or fails writes one audit entry, actor "system", with counts only.
 *  - A blocked job (the purge until S6) refuses to run at all: no row, no audit entry, nothing touched. It is never
 *    scheduled in crons.ts.
 *  - Everything is internal: no client can run, claim or step a job.
 */
export type JobStepResult = { changed: number; more: boolean };
export type ActiveJob = {
  status: "active";
  description: string;
  /** One run per period. */
  everyMs: number;
  /** At most this many steps per run; the rest waits for the next period. */
  maxSteps: number;
  /**
   * One step: one transaction. Acts on everything due as of `asOf`, and says whether more is left. `steps` is how many
   * steps this run has already done, across attempts.
   */
  step: (ctx: MutationCtx, run: { asOf: number; steps: number }) => Promise<JobStepResult>;
};
export type BlockedJob = { status: "blocked"; description: string; blockedOn: string };
export type Job = ActiveJob | BlockedJob;
export type Claim = { runId: Id<"scheduledRuns">; attempt: number; asOf: number; maxSteps: number };

/** `area.action`, lower case: `rate-limit.sweep`. */
export const JOB_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
export const MIN_PERIOD_MS = 60_000;
export const MAX_STEPS = 100;
/** A run still "running" after this long is taken to have died, and may be claimed again. */
export const LEASE_MS = 30 * 60_000;
/** An error code is a short ConvexError code: anything longer, or not lower-case, is recorded as "error". */
export const ERROR_CODE = /^[a-z][a-z0-9_]{0,31}$/;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** (JOB1 retention) How long a finished run's record is kept. Its audit entry stays in the audit log. */
export const SCHEDULED_RUNS_KEEP_MS = 90 * DAY;
/** (JOB1 retention) Run records deleted per step of `scheduled-runs.prune`. */
export const SCHEDULED_RUNS_PRUNE_BATCH = 200;

/**
 * (JOB1 retention, the `scheduled-runs.prune` job) Deletes one bounded batch of run records whose period started more
 * than `SCHEDULED_RUNS_KEEP_MS` before `now`, oldest first, for every job. Never deleted: a run still in progress (a
 * "running" row inside its lease) and the newest row of each job, which `claimRun` reads to count missed periods. A
 * deleted row's period is long past, so it can't be claimed again: pruning never lets a run repeat.
 */
export async function pruneScheduledRuns(ctx: MutationCtx, { now }: { now: number }): Promise<{ deleted: number; more: boolean }> {
  const rows = await ctx.db.query("scheduledRuns").withIndex("by_slot", (q) => q.lt("slotAt", now - SCHEDULED_RUNS_KEEP_MS)).take(SCHEDULED_RUNS_PRUNE_BATCH);
  const newest = new Map<string, Id<"scheduledRuns"> | undefined>();
  let deleted = 0;
  for (const row of rows) {
    if (row.status === "running" && now - row.ranAt < LEASE_MS) continue;
    if (!newest.has(row.job)) {
      newest.set(row.job, (await ctx.db.query("scheduledRuns").withIndex("by_job_slot", (q) => q.eq("job", row.job)).order("desc").first())?._id);
    }
    if (newest.get(row.job) === row._id) continue;
    await ctx.db.delete(row._id);
    deleted += 1;
  }
  // Kept rows (each job's newest) sit at the front of every batch, so a full batch counts as "more" only if it deleted
  // something: a batch of nothing but kept rows ends the run instead of repeating it.
  return { deleted, more: rows.length === SCHEDULED_RUNS_PRUNE_BATCH && deleted > 0 };
}

/**
 * The jobs, by name, frozen. Register a job only once its target exists; no placeholder entries.
 *
 * Retention (owner, 2026-12-16): `scheduled-runs.prune` keeps run records for 90 days (each run's audit entry stays in
 * the audit log), and `reveal-usage.prune` keeps 30 past Central days of reveal counts (convex/authz/revealLimit.ts,
 * the table's only reader and writer).
 *
 * Registration points for the jobs other slices add (each adds its entry here, a cron in convex/crons.ts, and a
 * time-travel test in jobs.test.ts):
 *  - TODO(EN1): reminders (interview, feedback due, job closing, request waiting, follow-up, without-AI due).
 *  - TODO(EN1): job auto-close on its Closes on date, through the normal close path, sending the existing notice once.
 *  - TODO(AG1): evidence re-check every N days (AG1's re-check setting), marking changed sources stale. A stale score
 *    must be unavailable even when this job has not run (T4 rule): the reader checks the age, not this job.
 *  - TODO(DR1): the 45-day data-request clock, with one extension.
 *  - TODO(NT1): the AI-change notice fan-out ("How AI ratings work is changing") after a JM1 provider, model,
 *    threshold or question-set change. JM1 records the change and the pause; NT1 sends the notices.
 *  - TODO(AC1): the 14-day company closure.
 */
export const JOBS: Readonly<Record<string, Job>> = Object.freeze({
  "scheduled-runs.prune": {
    status: "active",
    description: "Delete run records older than 90 days, keeping each job's newest and any run in progress (JOB1 retention).",
    everyMs: DAY,
    maxSteps: 50,
    step: async (ctx, { asOf }) => {
      const { deleted, more } = await pruneScheduledRuns(ctx, { now: asOf });
      return { changed: deleted, more };
    },
  },
  "reveal-usage.prune": {
    status: "active",
    description: "Delete daily reveal counts more than 30 Central days old (B1); only today's count is ever read.",
    everyMs: DAY,
    maxSteps: 50,
    step: async (ctx, { asOf }) => {
      const { deleted, more } = await pruneRevealUsage(ctx, { now: asOf });
      return { changed: deleted, more };
    },
  },
  "rate-limit.sweep": {
    status: "active",
    description: "Delete rate-limit buckets that are full again (RL1): a full bucket is the same as no bucket.",
    everyMs: HOUR,
    maxSteps: 50,
    step: async (ctx, { asOf }) => {
      const { deleted, more } = await sweepFullBuckets(ctx, { now: asOf });
      return { changed: deleted, more };
    },
  },
  "storage.orphan-sweep": {
    status: "active",
    description: "Delete stored files that nothing refers to and that are past the upload window (FS1).",
    everyMs: HOUR,
    maxSteps: 50,
    step: async (ctx, { asOf }) => {
      const { deleted, more } = await sweepOrphanFiles(ctx, { now: asOf });
      return { changed: deleted, more };
    },
  },
  // TODO(S6): the 4-year purge of the restricted archive. It refuses to run until S6 lands and defines the archive and
  // the counsel-signed retention rule; S6 replaces this entry with an active one and adds its cron.
  "archive.purge": {
    status: "blocked",
    description: "Purge the restricted archive after 4 years (S6).",
    blockedOn: "S6",
  },
});

/** TEST ONLY: jobs a test registers for itself through `registerTestJob`. Empty outside vitest. */
const testJobs: Record<string, Job> = {};

/** TEST ONLY: registers a job for one test and returns its removal. Refused outside vitest, so a deployment never has one. */
export function registerTestJob(name: string, job: Job): () => void {
  if (process.env.VITEST !== "true") throw new ConvexError("job_test_hook_refused");
  if (Object.prototype.hasOwnProperty.call(JOBS, name)) throw new ConvexError("job_test_hook_refused");
  testJobs[name] = job;
  return () => {
    delete testJobs[name];
  };
}

/**
 * The jobs this deployment runs: `JOBS`, plus the TEST-ONLY concurrency smoke job on a local deployment that opts in
 * (jobsSmoke.ts), plus jobs a test registered. Production runs `JOBS` only.
 */
export function registry(env: Record<string, string | undefined> = process.env): Readonly<Record<string, Job>> {
  return { ...testJobs, ...(jobSmokeEnabled(env) ? { [SMOKE_JOB_NAME]: SMOKE_JOB } : {}), ...JOBS };
}

/** Refuses a malformed job table: a bad name, period, step cap or blocking slice. */
export function checkJobs(jobs: Record<string, Job>): void {
  for (const [name, job] of Object.entries(jobs)) {
    const ok = JOB_NAME.test(name) && (job.status === "active"
      ? Number.isInteger(job.everyMs) && job.everyMs >= MIN_PERIOD_MS &&
        Number.isInteger(job.maxSteps) && job.maxSteps >= 1 && job.maxSteps <= MAX_STEPS
      : job.blockedOn.length > 0);
    if (!ok) throw new ConvexError("job_invalid");
  }
}

/** The active job by name; refuses an unknown job and a blocked one. */
function activeJob(name: string): ActiveJob {
  const jobs = registry();
  const job = Object.prototype.hasOwnProperty.call(jobs, name) ? jobs[name] : undefined;
  if (job === undefined) throw new ConvexError("job_unknown");
  if (job.status !== "active") throw new ConvexError("job_blocked");
  checkJobs({ [name]: job });
  return job;
}

/** Claims this period's run of `job` at `now`, or returns null when it already ran (or is running) this period. */
export async function claimRun(ctx: MutationCtx, name: string, now: number): Promise<Claim | null> {
  const job = activeJob(name);
  const slotAt = Math.floor(now / job.everyMs) * job.everyMs;
  const key = new Date(slotAt).toISOString();
  const existing = await ctx.db.query("scheduledRuns").withIndex("by_job_key", (q) => q.eq("job", name).eq("key", key)).unique();
  if (existing?.status === "done") return null;
  if (existing?.status === "running" && now - existing.ranAt < LEASE_MS) return null;
  // The periods between the last run (of any outcome) and this one in which the job never ran.
  const previous = await ctx.db.query("scheduledRuns").withIndex("by_job_slot", (q) => q.eq("job", name).lt("slotAt", slotAt)).order("desc").first();
  const missed = previous === null ? 0 : Math.round((slotAt - previous.slotAt) / job.everyMs) - 1;
  const attempt = (existing?.attempts ?? 0) + 1;
  const fields = { ranAt: now, status: "running" as const, attempts: attempt, finishedAt: null, more: false, missed, error: null };
  // A reclaimed run keeps the steps and changes its earlier attempts committed.
  const runId = existing === null
    ? await ctx.db.insert("scheduledRuns", { job: name, key, slotAt, steps: 0, changed: 0, ...fields })
    : (await ctx.db.patch(existing._id, fields), existing._id);
  return { runId, attempt, asOf: now, maxSteps: job.maxSteps };
}

/** The run, if it is still the one claimed with `attempt` and still running; otherwise refused. */
async function currentRun(ctx: MutationCtx, runId: Id<"scheduledRuns">, attempt: number): Promise<Doc<"scheduledRuns">> {
  const run = await ctx.db.get(runId);
  if (run === null || run.status !== "running" || run.attempts !== attempt) throw new ConvexError("job_run_superseded");
  return run;
}

function summary(run: Doc<"scheduledRuns">): string {
  return `slot ${run.key}; attempt ${run.attempts}; steps ${run.steps}; changed ${run.changed}`;
}

/**
 * An audit reason never over appendAudit's limit, so recording a run can never fail on its own length. With error
 * codes capped at 32 characters no reason reaches it today (a test pins the longest); this keeps that true if the
 * summary grows.
 */
export const MAX_REASON = 128;
export function clip(reason: string): string {
  return reason.length <= MAX_REASON ? reason : reason.slice(0, MAX_REASON);
}

/** A short error code for the record: a ConvexError's code, or "error". Never the error's text. */
export function errorCode(error: unknown): string {
  const data = (error as { data?: unknown } | null)?.data;
  return typeof data === "string" && ERROR_CODE.test(data) ? data : "error";
}

export const claim = internalMutation({
  args: { job: v.string() },
  handler: (ctx, { job }): Promise<Claim | null> => claimRun(ctx, job, Date.now()),
});

export const step = internalMutation({
  args: { runId: v.id("scheduledRuns"), attempt: v.number() },
  handler: async (ctx, { runId, attempt }): Promise<{ more: boolean }> => {
    const run = await currentRun(ctx, runId, attempt);
    const result: unknown = await activeJob(run.job).step(ctx, { asOf: run.ranAt, steps: run.steps });
    const { changed, more } = (result ?? {}) as Partial<JobStepResult>;
    if (!Number.isInteger(changed) || (changed as number) < 0 || typeof more !== "boolean") throw new ConvexError("job_bad_result");
    await ctx.db.patch(runId, { steps: run.steps + 1, changed: run.changed + (changed as number), more });
    return { more };
  },
});

export const finish = internalMutation({
  args: { runId: v.id("scheduledRuns"), attempt: v.number() },
  handler: async (ctx, { runId, attempt }): Promise<void> => {
    const run = await currentRun(ctx, runId, attempt);
    await ctx.db.patch(runId, { status: "done", finishedAt: Date.now() });
    await appendAudit(ctx, {
      actorId: "system", action: "job.run", targetKind: "job", targetId: run.job,
      reason: clip(`${summary(run)}; more ${run.more}; missed ${run.missed}`),
    });
  },
});

export const fail = internalMutation({
  args: { runId: v.id("scheduledRuns"), attempt: v.number(), error: v.string() },
  handler: async (ctx, { runId, attempt, error }): Promise<void> => {
    const run = await ctx.db.get(runId);
    // A stale runner's report changes nothing.
    if (run === null || run.status !== "running" || run.attempts !== attempt) return;
    const code = errorCode({ data: error });
    await ctx.db.patch(runId, { status: "failed", finishedAt: Date.now(), error: code });
    await appendAudit(ctx, { actorId: "system", action: "job.failed", targetKind: "job", targetId: run.job, reason: clip(`${summary(run)}; error ${code}`) });
  },
});

/** Runs this period's run of `job` if it has not run: claim, steps until done or capped, finish (or fail). */
export const tick = internalAction({
  args: { job: v.string() },
  handler: async (ctx, { job }): Promise<{ ran: boolean; steps: number; more: boolean }> => {
    const claimed: Claim | null = await ctx.runMutation(internal.authz.jobs.claim, { job });
    if (claimed === null) return { ran: false, steps: 0, more: false };
    const { runId, attempt, maxSteps } = claimed;
    let steps = 0;
    let more = true;
    try {
      while (more && steps < maxSteps) {
        ({ more } = await ctx.runMutation(internal.authz.jobs.step, { runId, attempt }));
        steps += 1;
      }
      await ctx.runMutation(internal.authz.jobs.finish, { runId, attempt });
    } catch (error) {
      await ctx.runMutation(internal.authz.jobs.fail, { runId, attempt, error: errorCode(error) });
      throw error;
    }
    return { ran: true, steps, more };
  },
});

/** Ticks every active job: for an operator after an outage, so the gap is covered before the next cron fires. */
export const catchUp = internalAction({
  args: {},
  handler: async (ctx): Promise<{ job: string; ran: boolean }[]> => {
    const results = [];
    for (const [name, job] of Object.entries(registry())) {
      if (job.status !== "active") continue;
      const { ran } = await ctx.runAction(internal.authz.jobs.tick, { job: name });
      results.push({ job: name, ran });
    }
    return results;
  },
});
