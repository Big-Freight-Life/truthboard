import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * (FS1) The orphan-file sweep: deletes stored files that nothing refers to, for the JOB1 job `storage.orphan-sweep`.
 *
 * CONTRACT (published before the implementation):
 *  - An orphan is a stored file that no reference names (`STORAGE_REFERENCES`: today a document source's
 *    `sources.by_storage`) and that is older than `ORPHAN_GRACE_MS`. That is longer than an upload ticket lives, so an
 *    upload still being registered is never swept; a registration racing the sweep reads the same index range, so OCC
 *    serializes them.
 *  - It reads stored files in creation order from a cursor (`storageSweeps`, one row), at most `SWEEP_BATCH` a step,
 *    never past `now - ORPHAN_GRACE_MS`, and moves the cursor past every file it checked. A file behind a source is
 *    deleted with that source (removal, a refused upload), never by the sweep, so a file the cursor passed is never
 *    left behind.
 *  - It deletes only the stored file; no row. It never reads a file's content.
 *  - REGISTRATION POINT: any later slice that keeps a stored file (company logos, exports) must add its reference
 *    check to `STORAGE_REFERENCES`, or the sweep will delete its files.
 */

/** Longer than an upload ticket lives (1 hour): an orphan has had every chance to be registered. */
export const ORPHAN_GRACE_MS = 2 * 60 * 60_000;
/** Stored files checked per step. */
export const SWEEP_BATCH = 100;

/** Each says whether something still refers to a stored file. */
export const STORAGE_REFERENCES: ReadonlyArray<(ctx: MutationCtx, storageId: Id<"_storage">) => Promise<boolean>> = Object.freeze([
  // A document source (C2b-1): pending, ingested or quarantined. Removal and refusal delete the file themselves.
  async (ctx: MutationCtx, storageId: Id<"_storage">) =>
    (await ctx.db.query("sources").withIndex("by_storage", (q) => q.eq("storageId", storageId)).first()) !== null,
]);

async function referenced(ctx: MutationCtx, storageId: Id<"_storage">): Promise<boolean> {
  for (const check of STORAGE_REFERENCES) if (await check(ctx, storageId)) return true;
  return false;
}

export async function sweepOrphanFiles(ctx: MutationCtx, { now }: { now: number }): Promise<{ deleted: number; more: boolean }> {
  // One cursor row; take(2) keeps the read bounded, and a stray duplicate only ever moves a cursor forward.
  const cursors = await ctx.db.query("storageSweeps").withIndex("by_creation_time").take(2);
  const row = cursors[0] ?? null;
  const from = row?.cursor ?? 0;
  const until = now - ORPHAN_GRACE_MS;
  if (until <= from) return { deleted: 0, more: false };
  const batch = await ctx.db.system
    .query("_storage")
    .withIndex("by_creation_time", (q) => q.gt("_creationTime", from).lte("_creationTime", until))
    .take(SWEEP_BATCH);
  let deleted = 0;
  for (const file of batch) {
    if (await referenced(ctx, file._id)) continue;
    await ctx.storage.delete(file._id);
    deleted += 1;
  }
  const last = batch.at(-1);
  if (last) {
    const cursor = last._creationTime;
    if (row) await ctx.db.patch(row._id, { cursor, updatedAt: now });
    else await ctx.db.insert("storageSweeps", { cursor, updatedAt: now });
  }
  return { deleted, more: batch.length === SWEEP_BATCH };
}
