import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation, type MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { sweepFullBuckets } from "./rateLimit";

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
 *    later steps are refused (each step carries the attempt number it was claimed with).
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
  /** One step: one transaction. Acts on everything due as of `asOf`, and says whether more is left. */
  step: (ctx: MutationCtx, run: { asOf: number }) => Promise<JobStepResult>;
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

const HOUR = 3_600_000;

/**
 * The jobs, by name. Register a job only once its target exists; no placeholder entries.
 *
 * Registration points for the jobs other slices add (each adds its entry here, a cron in convex/crons.ts, and a
 * time-travel test in jobs.test.ts):
 *  - TODO(EN1): reminders (interview, feedback due, job closing, request waiting, follow-up, without-AI due).
 *  - TODO(EN1): job auto-close on its Closes on date, through the normal close path, sending the existing notice once.
 *  - TODO(AG1): evidence re-check every N days (AG1's re-check setting), marking changed sources stale. A stale score
 *    must be unavailable even when this job has not run (T4 rule): the reader checks the age, not this job.
 *  - TODO(DR1): the 45-day data-request clock, with one extension.
 *  - TODO(JM1): the AI-change notice fan-out.
 *  - TODO(AC1): the 14-day company closure.
 */
export const JOBS: Record<string, Job> = {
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
  // TODO(S6): the 4-year purge of the restricted archive. It refuses to run until S6 lands and defines the archive and
  // the counsel-signed retention rule; S6 replaces this entry with an active one and adds its cron.
  "archive.purge": {
    status: "blocked",
    description: "Purge the restricted archive after 4 years (S6).",
    blockedOn: "S6",
  },
};

/** Refuses a malformed job table. */
export function checkJobs(jobs: Record<string, Job>): void {
  void jobs;
  throw new ConvexError("job_runner_not_ready");
}

/** Claims this period's run of `job` at `now`, or returns null when it already ran (or is running) this period. */
export async function claimRun(ctx: MutationCtx, job: string, now: number): Promise<Claim | null> {
  void ctx, job, now;
  throw new ConvexError("job_runner_not_ready");
}

export const claim = internalMutation({
  args: { job: v.string() },
  handler: async (): Promise<Claim | null> => {
    throw new ConvexError("job_runner_not_ready");
  },
});

export const step = internalMutation({
  args: { runId: v.id("scheduledRuns"), attempt: v.number() },
  handler: async (): Promise<{ more: boolean }> => {
    throw new ConvexError("job_runner_not_ready");
  },
});

export const finish = internalMutation({
  args: { runId: v.id("scheduledRuns"), attempt: v.number() },
  handler: async (): Promise<void> => {
    throw new ConvexError("job_runner_not_ready");
  },
});

export const fail = internalMutation({
  args: { runId: v.id("scheduledRuns"), attempt: v.number(), error: v.string() },
  handler: async (): Promise<void> => {
    throw new ConvexError("job_runner_not_ready");
  },
});

/** Runs this period's run of `job` if it has not run: claim, steps until done or capped, finish (or fail). */
export const tick = internalAction({
  args: { job: v.string() },
  handler: async (): Promise<{ ran: boolean; steps: number; more: boolean }> => {
    throw new ConvexError("job_runner_not_ready");
  },
});

/** Ticks every active job: for an operator after an outage, so the gap is covered before the next cron fires. */
export const catchUp = internalAction({
  args: {},
  handler: async (): Promise<{ job: string; ran: boolean }[]> => {
    throw new ConvexError("job_runner_not_ready");
  },
});
