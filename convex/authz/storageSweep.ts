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
export const STORAGE_REFERENCES: ReadonlyArray<(ctx: MutationCtx, storageId: Id<"_storage">) => Promise<boolean>> = [];

export async function sweepOrphanFiles(_ctx: MutationCtx, _opts: { now: number }): Promise<{ deleted: number; more: boolean }> {
  return { deleted: 0, more: false };
}
