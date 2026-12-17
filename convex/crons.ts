import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

/**
 * (JOB1) The schedule: one cron per ACTIVE job in convex/authz/jobs.ts, each calling the runner's `tick`, which runs a
 * job at most once per period whatever fires it. A blocked job (the purge, until S6) is never scheduled here; a test
 * checks this list against the job table. Minutes are spread off the hour.
 */
const crons = cronJobs();

crons.hourly("rate-limit sweep", { minuteUTC: 23 }, internal.authz.jobs.tick, { job: "rate-limit.sweep" });
crons.hourly("storage orphan sweep", { minuteUTC: 41 }, internal.authz.jobs.tick, { job: "storage.orphan-sweep" });
crons.daily("scheduled runs prune", { hourUTC: 10, minuteUTC: 17 }, internal.authz.jobs.tick, { job: "scheduled-runs.prune" });
crons.daily("reveal usage prune", { hourUTC: 10, minuteUTC: 47 }, internal.authz.jobs.tick, { job: "reveal-usage.prune" });

export default crons;
