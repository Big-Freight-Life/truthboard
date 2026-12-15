import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { modules } from "../test.setup";
import { UPLOAD_TICKET_TTL_MS } from "../candidate/documentLimits";
import crons from "../crons";
import { JOBS } from "./jobs";
import { ORPHAN_GRACE_MS, STORAGE_REFERENCES, SWEEP_BATCH, sweepOrphanFiles } from "./storageSweep";
import { insertUser } from "./world.test-helper";

/** (FS1) The orphan-file sweep: deletes stored files nothing refers to, once they are past the upload window. */
const store = (t: ReturnType<typeof convexTest>, text = "x") => t.run((ctx) => ctx.storage.store(new Blob([text])));
const exists = (t: ReturnType<typeof convexTest>, id: any) => t.run(async (ctx) => (await ctx.storage.get(id)) !== null);
const sweep = (t: ReturnType<typeof convexTest>, now: number) => t.run((ctx) => sweepOrphanFiles(ctx, { now }));
const later = () => Date.now() + ORPHAN_GRACE_MS + 60_000;

describe("FS1 orphan-file sweep", () => {
  it("waits longer than an upload ticket lives, and checks a source reference", () => {
    expect(ORPHAN_GRACE_MS).toBeGreaterThan(UPLOAD_TICKET_TTL_MS);
    expect(STORAGE_REFERENCES.length).toBeGreaterThanOrEqual(1);
  });

  it("is a registered hourly job with a cron", () => {
    expect(JOBS["storage.orphan-sweep"]).toMatchObject({ status: "active", everyMs: 60 * 60_000 });
    expect(JSON.stringify(crons)).toContain("storage.orphan-sweep");
  });

  it("deletes an old orphan, keeps a file behind a source, and never touches a row", async () => {
    const t = convexTest(schema, modules);
    const orphan = await store(t, "orphan");
    const kept = await store(t, "evidence");
    const sourceId = await t.run(async (ctx) => {
      const candidateId = await insertUser(ctx, "candidate", "candidate");
      return ctx.db.insert("sources", { candidateId, kind: "document", status: "ingested", storageId: kept, byteSize: 8, originalName: "a.txt", documentType: "text", createdAt: 1 });
    });
    expect(await sweep(t, later())).toEqual({ deleted: 1, more: false });
    expect(await exists(t, orphan)).toBe(false);
    expect(await exists(t, kept)).toBe(true);
    expect(await t.run((ctx) => ctx.db.get(sourceId))).toMatchObject({ storageId: kept, status: "ingested" });
  });

  it("leaves a file still inside the upload window for a later run", async () => {
    const t = convexTest(schema, modules);
    const fresh = await store(t);
    expect(await sweep(t, Date.now())).toEqual({ deleted: 0, more: false });
    expect(await exists(t, fresh)).toBe(true);
    // Once past the window, the same file is swept: the cursor never moved past it.
    expect(await sweep(t, later())).toEqual({ deleted: 1, more: false });
    expect(await exists(t, fresh)).toBe(false);
  });

  it("checks each file once: the cursor moves past every file it read", async () => {
    const t = convexTest(schema, modules);
    const kept = await store(t, "evidence");
    await t.run(async (ctx) => {
      const candidateId = await insertUser(ctx, "candidate", "candidate");
      await ctx.db.insert("sources", { candidateId, kind: "document", status: "ingested", storageId: kept, byteSize: 8, originalName: "a.txt", documentType: "text", createdAt: 1 });
    });
    const now = later();
    expect(await sweep(t, now)).toEqual({ deleted: 0, more: false });
    const cursor = await t.run((ctx) => ctx.db.query("storageSweeps").collect());
    expect(cursor).toHaveLength(1);
    expect(cursor[0]!.cursor).toBeGreaterThanOrEqual(await t.run(async (ctx) => (await ctx.db.system.get(kept))!._creationTime));
    expect(cursor[0]!.cursor).toBeLessThanOrEqual(now - ORPHAN_GRACE_MS);
    // A second run reads nothing new.
    expect(await sweep(t, now)).toEqual({ deleted: 0, more: false });
  });

  it("never re-reads: full batches of kept files don't hide an orphan stored after them, and one cursor row is kept", async () => {
    const t = convexTest(schema, modules);
    const kept: Array<Awaited<ReturnType<typeof store>>> = [];
    for (let i = 0; i < 2 * SWEEP_BATCH; i++) kept.push(await store(t, `k${i}`));
    await t.run(async (ctx) => {
      const candidateId = await insertUser(ctx, "candidate", "candidate");
      for (const storageId of kept) await ctx.db.insert("sources", { candidateId, kind: "document", status: "ingested", storageId, byteSize: 2, originalName: "a.txt", documentType: "text", createdAt: 1 });
    });
    const orphan = await store(t, "orphan");
    const now = later();
    expect(await sweep(t, now)).toEqual({ deleted: 0, more: true });
    expect(await sweep(t, now)).toEqual({ deleted: 0, more: true });
    expect(await sweep(t, now)).toEqual({ deleted: 1, more: false });
    expect(await exists(t, orphan)).toBe(false);
    expect(await t.run((ctx) => ctx.db.query("storageSweeps").collect())).toHaveLength(1);
  });

  it("reads at most a batch a step and says when more is left", async () => {
    const t = convexTest(schema, modules);
    for (let i = 0; i < SWEEP_BATCH + 3; i++) await store(t, `f${i}`);
    const now = later();
    expect(await sweep(t, now)).toEqual({ deleted: SWEEP_BATCH, more: true });
    expect(await sweep(t, now)).toEqual({ deleted: 3, more: false });
    expect(await t.run(async (ctx) => (await ctx.db.system.query("_storage").collect()).length)).toBe(0);
  });
});
