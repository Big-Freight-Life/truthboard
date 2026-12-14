import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { realIssuerConfigured } from "../identity/authProviders";
import { isLoopbackUrl } from "./e2eSeed";
import type { ActiveJob } from "./jobs";

type Env = Record<string, string | undefined>;

/**
 * (JOB1) TEST-ONLY: a concurrency check of the job runner against a real backend. convex-test runs mutations one at a
 * time, so only a real backend shows that Convex's optimistic concurrency control lets exactly one of many concurrent
 * claims of a period win. The CI step `scripts/ci/job-concurrency.sh` calls `burst` on the local deployment.
 * Everything here refuses unless the deployment opts in with TRUTHBOARD_JOB_SMOKE=1, is local (loopback cloud URL) and
 * has no real issuer; the smoke job is in the runner's registry only then (`registry` in jobs.ts).
 */
export const SMOKE_JOB_NAME = "ci.job-smoke";
/** Each run of the smoke job takes exactly this many steps, so a run that acted twice shows more. */
export const SMOKE_STEPS = 3;
const MAX_TICKS = 50;

export const SMOKE_JOB: ActiveJob = {
  status: "active",
  description: "TEST ONLY: the CI job-runner concurrency check.",
  everyMs: 3_600_000,
  maxSteps: 10,
  // Its acts are the run's own step and change counts, written in the same transaction as each step.
  step: async (_ctx, { steps }) => ({ changed: 1, more: steps + 1 < SMOKE_STEPS }),
};

export function jobSmokeEnabled(env: Env): boolean {
  return env.TRUTHBOARD_JOB_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);
}

function requireEnabled(): void {
  if (!jobSmokeEnabled(process.env)) throw new ConvexError("job_smoke_disabled");
}

type SmokeRun = { key: string; status: string; attempts: number; steps: number; changed: number };

/** Forgets the smoke job's runs, so a burst starts from a period it has not run in. */
export const reset = internalMutation({
  args: {},
  handler: async (ctx): Promise<number> => {
    requireEnabled();
    const rows = await ctx.db.query("scheduledRuns").withIndex("by_job_slot", (q) => q.eq("job", SMOKE_JOB_NAME)).take(1000);
    for (const row of rows) await ctx.db.delete(row._id);
    return rows.length;
  },
});

export const runs = internalQuery({
  args: {},
  handler: async (ctx): Promise<SmokeRun[]> => {
    requireEnabled();
    const rows = await ctx.db.query("scheduledRuns").withIndex("by_job_slot", (q) => q.eq("job", SMOKE_JOB_NAME)).take(1000);
    return rows.map(({ key, status, attempts, steps, changed }) => ({ key, status, attempts, steps, changed }));
  },
});

/**
 * Fires `ticks` ticks of the smoke job at once, each its own action and transactions, and reports how many ran and the
 * run records. A sound runner runs it once per period (twice only if the burst straddles an hour), each run with
 * exactly SMOKE_STEPS steps and changes.
 */
export const burst = internalAction({
  args: { ticks: v.number() },
  handler: async (ctx, { ticks }): Promise<{ ran: number; skipped: number; failed: number; runs: SmokeRun[] }> => {
    requireEnabled();
    if (!Number.isInteger(ticks) || ticks < 2 || ticks > MAX_TICKS) throw new ConvexError("job_smoke_ticks");
    await ctx.runMutation(internal.authz.jobsSmoke.reset, {});
    const results = await Promise.allSettled(
      Array.from({ length: ticks }, () => ctx.runAction(internal.authz.jobs.tick, { job: SMOKE_JOB_NAME })),
    );
    const ran = results.filter((r) => r.status === "fulfilled" && r.value.ran).length;
    const skipped = results.filter((r) => r.status === "fulfilled" && !r.value.ran).length;
    return { ran, skipped, failed: ticks - ran - skipped, runs: await ctx.runQuery(internal.authz.jobsSmoke.runs, {}) };
  },
});
