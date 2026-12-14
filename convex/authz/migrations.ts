import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type DatabaseWriter, type MutationCtx } from "../_generated/server";
import { appendAudit, LOG_TABLES } from "./logs";
import { INSTANCE_DEFAULT_MODE_MIGRATION } from "./instance";
import { deleteSmokeCompanies, SMOKE_MIGRATION, smokeMigrationEnabled } from "./migrationSmoke";

/**
 * (SC1) Data migrations: versioned, idempotent, resumable in batches, with a dry run, and recorded in the
 * `migrations` table. They live in convex/authz because only authz may write protected tables, and a migration
 * may need to. Every function here is internal: no client can call it; an operator runs it with `npx convex run`.
 *
 * CONTRACT (published before the implementation):
 *  - A migration's id is `YYYY-MM-DD-NN-name` (lower-case words joined by hyphens). The registry is sorted by id,
 *    ids are unique, and `runAll` runs them in that order.
 *  - `batch` handles at most `batchSize` rows from `cursor` and returns the next cursor, whether it is done, and how
 *    many rows it changed (or, in a dry run, would change). It must be idempotent: a row already migrated is left
 *    alone and not counted, so running a finished migration again from scratch changes nothing.
 *  - In a dry run the database handle refuses every write; a migration reports what it would change instead. In a
 *    real run it refuses writes to the logs and the migration record (only the runner and appendAudit write those).
 *  - Each batch is one transaction and records its cursor in the same transaction, so a stopped run resumes where
 *    it stopped. A batch that is not done must move the cursor, or the run stops as making no progress.
 *  - A real run that finishes writes one audit entry, actor `system`, with its version, name and total change count.
 *    A finished real run is never run again. A new dry run always starts from the beginning.
 */
export type MigrationBatchArgs = { cursor: string | null; batchSize: number; dryRun: boolean };
export type MigrationBatchResult = { cursor: string | null; done: boolean; changed: number };
export type Migration = {
  id: string;
  description: string;
  batchSize?: number;
  batch: (ctx: { db: DatabaseWriter }, args: MigrationBatchArgs) => Promise<MigrationBatchResult>;
};
/** One step: whether the migration is now done, whether it was already done (nothing ran), the recorded batch total, and this batch's changes. */
export type StepResult = { done: boolean; skipped: boolean; batches: number; changed: number };
/** A whole run: whether it was already done, and the batches and changes of this run only. */
export type RunResult = { skipped: boolean; batches: number; changed: number };

/** `YYYY-MM-DD-NN-name`. */
export const MIGRATION_ID = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/;
/** Keeps the audit entry's detail (version, name, count) inside the log's field limit. */
export const MAX_ID_LENGTH = 80;
export const DEFAULT_BATCH_SIZE = 100;
export const MAX_BATCH_SIZE = 1000;

/** The production registry, oldest first. IN1 added the first. */
export const MIGRATIONS: readonly Migration[] = [INSTANCE_DEFAULT_MODE_MIGRATION];

/**
 * The migrations this deployment runs: the production registry, plus the test-only smoke migration on a local
 * deployment that opts in (see migrationSmoke.ts). Read on every call, so the deployment's environment decides.
 */
export function registry(env: Record<string, string | undefined> = process.env): readonly Migration[] {
  return smokeMigrationEnabled(env) ? [...MIGRATIONS, SMOKE_MIGRATION] : MIGRATIONS;
}

/** Refuses a registry with a malformed, duplicate or out-of-order id, or an out-of-range batch size. */
export function checkRegistry(migrations: readonly Migration[]): void {
  const seen = new Set<string>();
  let previous: string | null = null;
  for (const migration of migrations) {
    if (!MIGRATION_ID.test(migration.id) || migration.id.length > MAX_ID_LENGTH) throw new ConvexError("migration_invalid_id");
    if (seen.has(migration.id)) throw new ConvexError("migration_duplicate_id");
    if (previous !== null && migration.id < previous) throw new ConvexError("migration_out_of_order");
    const size = migration.batchSize ?? DEFAULT_BATCH_SIZE;
    if (!Number.isInteger(size) || size < 1 || size > MAX_BATCH_SIZE) throw new ConvexError("migration_invalid_batch_size");
    seen.add(migration.id);
    previous = migration.id;
  }
}

/**
 * The database a dry run gets: the reads, built from an allow-list, and writes that refuse. Nothing else of the real
 * handle (a table writer, say) is reachable, so a migration that forgets to check `dryRun` fails instead of writing.
 */
function readOnly(db: DatabaseWriter): DatabaseWriter {
  const refuse = async (): Promise<never> => {
    throw new ConvexError("dry_run_write");
  };
  return Object.freeze({
    get: db.get.bind(db),
    query: db.query.bind(db),
    normalizeId: db.normalizeId.bind(db),
    system: db.system,
    insert: refuse,
    patch: refuse,
    replace: refuse,
    delete: refuse,
  }) as unknown as DatabaseWriter;
}

/**
 * Only the runner writes the migration record, and the logs are written only through appendAudit and appendAccess,
 * so a migration may not touch them directly.
 */
const RUNNER_ONLY_TABLES = [...LOG_TABLES, "migrations"] as const;

/**
 * The database a real run gets: the same allow-listed shape as a dry run's, with writes that go through except to the
 * runner-only tables, checked by table name (`insert`, and the `patch(table, id, ...)` forms) and by id.
 */
function guarded(db: DatabaseWriter): DatabaseWriter {
  const check = (table: unknown, id: unknown) => {
    if (typeof table === "string" && (RUNNER_ONLY_TABLES as readonly string[]).includes(table)) throw new ConvexError("migration_write_refused");
    if (typeof id === "string" && RUNNER_ONLY_TABLES.some((name) => db.normalizeId(name, id) !== null)) throw new ConvexError("migration_write_refused");
  };
  // `patch(id, value)` / `patch(table, id, value)`, and the same for replace; `delete(id)` / `delete(table, id)`.
  const byId = (method: "patch" | "replace" | "delete", withTable: number) => async (...args: unknown[]) => {
    if (args.length >= withTable) check(args[0], args[1]);
    else check(null, args[0]);
    return Reflect.apply(db[method], db, args) as Promise<void>;
  };
  return Object.freeze({
    get: db.get.bind(db),
    query: db.query.bind(db),
    normalizeId: db.normalizeId.bind(db),
    system: db.system,
    insert: async (table: string, value: unknown) => {
      check(table, null);
      return Reflect.apply(db.insert, db, [table, value]) as Promise<string>;
    },
    patch: byId("patch", 3),
    replace: byId("replace", 3),
    delete: byId("delete", 2),
  }) as unknown as DatabaseWriter;
}

const record = (ctx: MutationCtx, migrationId: string, dryRun: boolean) =>
  ctx.db.query("migrations").withIndex("by_migration_mode", (q) => q.eq("migrationId", migrationId).eq("dryRun", dryRun)).unique();

function checkResult(result: MigrationBatchResult, startedFrom: string | null): MigrationBatchResult {
  const sane = typeof result === "object" && result !== null && typeof result.done === "boolean" &&
    (result.cursor === null || typeof result.cursor === "string") &&
    Number.isInteger(result.changed) && result.changed >= 0;
  if (!sane) throw new ConvexError("migration_invalid_result");
  if (!result.done && result.cursor === startedFrom) throw new ConvexError("migration_no_progress");
  return { cursor: result.cursor, done: result.done, changed: result.changed };
}

/**
 * Starts a new dry run: its record, whatever its status (running, interrupted, failed or done), goes back to the start,
 * so the run reports the full count. A dry run's result is stale as soon as data changes. The real run's record is
 * never touched.
 */
export async function resetDryRun(ctx: MutationCtx, migrationId: string): Promise<void> {
  const row = await record(ctx, migrationId, true);
  if (row === null) return;
  await ctx.db.patch(row._id, { status: "running", started: Date.now(), finished: null, batches: 0, changed: 0, cursor: null });
}

/**
 * One batch of one migration, recorded in `migrations` in the same transaction: if the batch throws, neither its
 * writes nor its record commit, and the next step retries it. A finished run is skipped; a new dry run starts with
 * `resetDryRun`.
 */
export async function runStep(ctx: MutationCtx, migrations: readonly Migration[], migrationId: string, dryRun: boolean): Promise<StepResult> {
  checkRegistry(migrations);
  const migration = migrations.find((m) => m.id === migrationId);
  if (migration === undefined) throw new ConvexError("unknown_migration");
  const now = Date.now();
  let row = await record(ctx, migrationId, dryRun);
  if (row !== null && row.status === "done") return { done: true, skipped: true, batches: row.batches, changed: 0 };
  if (row === null) {
    const id = await ctx.db.insert("migrations", { migrationId, dryRun, status: "running", started: now, finished: null, batches: 0, changed: 0, cursor: null });
    row = (await ctx.db.get(id))!;
  }
  const batchSize = migration.batchSize ?? DEFAULT_BATCH_SIZE;
  const db = dryRun ? readOnly(ctx.db) : guarded(ctx.db);
  const result = checkResult(await migration.batch({ db }, { cursor: row.cursor, batchSize, dryRun }), row.cursor);
  const batches = row.batches + 1;
  const total = row.changed + result.changed;
  await ctx.db.patch(row._id, {
    status: result.done ? "done" : "running",
    finished: result.done ? Date.now() : null,
    batches,
    changed: total,
    cursor: result.cursor,
  });
  if (result.done && !dryRun) {
    // `YYYY-MM-DD-NN` is the version, the rest the name. The log has no detail field, so the detail goes in `reason`.
    const reason = `version ${migrationId.slice(0, 13)}; name ${migrationId.slice(14)}; changed ${total}`;
    await appendAudit(ctx, { actorId: "system", action: "migration.done", targetKind: "migration", targetId: migrationId, reason });
  }
  return { done: result.done, skipped: false, batches, changed: result.changed };
}

/** Runs steps until the migration is done; stops a run that exceeds `maxBatches`. */
export async function runToEnd(step: () => Promise<StepResult>, maxBatches = 100_000): Promise<RunResult> {
  let batches = 0;
  let changed = 0;
  while (batches < maxBatches) {
    const result = await step();
    if (result.skipped) return { skipped: true, batches: 0, changed: 0 };
    batches += 1;
    changed += result.changed;
    if (result.done) return { skipped: false, batches, changed };
  }
  throw new ConvexError("migration_too_many_batches");
}

/** Marks an unfinished run failed (creating its record if its first batch never committed). A finished run stays done. */
export async function recordFailure(ctx: MutationCtx, migrationId: string, dryRun: boolean): Promise<void> {
  const row = await record(ctx, migrationId, dryRun);
  if (row === null) {
    const now = Date.now();
    await ctx.db.insert("migrations", { migrationId, dryRun, status: "failed", started: now, finished: null, batches: 0, changed: 0, cursor: null });
  } else if (row.status !== "done") {
    await ctx.db.patch(row._id, { status: "failed" });
  }
}

const stepArgs = { migrationId: v.string(), dryRun: v.boolean() };

export const step = internalMutation({
  args: stepArgs,
  handler: (ctx, { migrationId, dryRun }): Promise<StepResult> => runStep(ctx, registry(), migrationId, dryRun),
});

const known = (migrationId: string) => {
  if (!registry().some((m) => m.id === migrationId)) throw new ConvexError("unknown_migration");
};

export const startDryRun = internalMutation({
  args: { migrationId: v.string() },
  handler: async (ctx, { migrationId }) => {
    known(migrationId);
    await resetDryRun(ctx, migrationId);
  },
});

export const markFailed = internalMutation({
  args: stepArgs,
  handler: async (ctx, { migrationId, dryRun }) => {
    known(migrationId);
    await recordFailure(ctx, migrationId, dryRun);
  },
});

type ActionRunner = { runMutation: ActionCtx["runMutation"] };

async function runOne(ctx: ActionRunner, migrationId: string, dryRun: boolean): Promise<RunResult> {
  if (!registry().some((m) => m.id === migrationId)) throw new ConvexError("unknown_migration");
  try {
    if (dryRun) await ctx.runMutation(internal.authz.migrations.startDryRun, { migrationId });
    return await runToEnd(() => ctx.runMutation(internal.authz.migrations.step, { migrationId, dryRun }));
  } catch (error) {
    await ctx.runMutation(internal.authz.migrations.markFailed, { migrationId, dryRun });
    throw error;
  }
}

/** Runs one migration to the end, one transaction per batch. `npx convex run authz/migrations:run '{"migrationId": "...", "dryRun": true}'` */
export const run = internalAction({
  args: stepArgs,
  handler: (ctx, { migrationId, dryRun }): Promise<RunResult> => runOne(ctx, migrationId, dryRun),
});

/** Runs every registered migration in order; stops at the first that fails. */
export const runAll = internalAction({
  args: { dryRun: v.boolean() },
  handler: async (ctx, { dryRun }): Promise<(RunResult & { migrationId: string })[]> => {
    const migrations = registry();
    checkRegistry(migrations);
    const results: (RunResult & { migrationId: string })[] = [];
    for (const migration of migrations) results.push({ migrationId: migration.id, ...(await runOne(ctx, migration.id, dryRun)) });
    return results;
  },
});

/**
 * (TEST ONLY) Lets scripts/ci/migrations-twice.sh run again on the same local deployment: forgets the smoke migration's
 * records (dry and real) and deletes the smoke companies, so the next run imports them afresh and changes them again.
 * Refused unless the smoke migration is enabled (opt-in, loopback, no real issuer); touches no other migration's record.
 */
export const resetSmoke = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (!smokeMigrationEnabled(process.env)) throw new ConvexError("migration_smoke_disabled");
    // At most two: the dry-run record and the real one.
    const rows = await ctx.db.query("migrations").withIndex("by_migration_mode", (q) => q.eq("migrationId", SMOKE_MIGRATION.id)).take(10);
    for (const row of rows) await ctx.db.delete(row._id);
    return { records: rows.length, companies: await deleteSmokeCompanies(ctx.db) };
  },
});

/** The migration records: ids, counts and times only. */
export const status = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("migrations").withIndex("by_creation_time").collect(); // full-read: status lists every migration record
    return rows.map(({ migrationId, dryRun, status, batches, changed, started, finished }) => ({ migrationId, dryRun, status, batches, changed, started, finished }));
  },
});
