import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation, internalQuery, type DatabaseWriter, type MutationCtx } from "../_generated/server";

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
 *  - In a dry run the database handle refuses every write; a migration reports what it would change instead.
 *  - Each batch is one transaction and records its cursor in the same transaction, so a stopped run resumes where
 *    it stopped. A batch that is not done must move the cursor, or the run stops as making no progress.
 *  - A real run that finishes writes one audit entry, actor `system`. A finished real run is never run again.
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
export const DEFAULT_BATCH_SIZE = 100;
export const MAX_BATCH_SIZE = 1000;

/** The production registry, oldest first. Empty until a slice needs a data migration. */
export const MIGRATIONS: readonly Migration[] = [];

/** Refuses a registry with a malformed, duplicate or out-of-order id, or an out-of-range batch size. */
export function checkRegistry(_migrations: readonly Migration[]): void {
  throw new ConvexError("not_implemented");
}

/** One batch of one migration, recorded in `migrations` in the same transaction. */
export async function runStep(_ctx: MutationCtx, _migrations: readonly Migration[], _migrationId: string, _dryRun: boolean): Promise<StepResult> {
  throw new ConvexError("not_implemented");
}

/** Runs steps until the migration is done; stops a run that exceeds `maxBatches`. */
export async function runToEnd(_step: () => Promise<StepResult>, _maxBatches = 100_000): Promise<RunResult> {
  throw new ConvexError("not_implemented");
}

/** Marks an unfinished run failed (creating its record if its first batch never committed). A finished run stays done. */
export async function recordFailure(_ctx: MutationCtx, _migrationId: string, _dryRun: boolean): Promise<void> {
  throw new ConvexError("not_implemented");
}

const stepArgs = { migrationId: v.string(), dryRun: v.boolean() };
const notImplemented = async (): Promise<never> => {
  throw new ConvexError("not_implemented");
};

export const step = internalMutation({ args: stepArgs, handler: notImplemented });
export const markFailed = internalMutation({ args: stepArgs, handler: notImplemented });
export const run = internalAction({ args: stepArgs, handler: async (): Promise<RunResult> => notImplemented() });
export const runAll = internalAction({ args: { dryRun: v.boolean() }, handler: async (): Promise<(RunResult & { migrationId: string })[]> => notImplemented() });
export const status = internalQuery({
  args: {},
  handler: async (): Promise<{ migrationId: string; dryRun: boolean; status: string; batches: number; changed: number; started: number; finished: number | null }[]> => notImplemented(),
});
