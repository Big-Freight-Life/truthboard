import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { buildWorld, who } from "../authz/world.test-helper";
import * as documents from "./documents";
import * as sources from "./sources";
import { DOCUMENT_FAILURE_MESSAGES, ORIGINAL_MISSING_MESSAGE, SCREENING_WAITING_MESSAGE } from "./documentLimits";
import { FAKE_SCANNER_ENV } from "./fileSafety";

/**
 * (FS1) Uploads are quarantined until scanned clean: never parsed, never read into excerpts, never served. Refused and
 * infected originals are deleted; removal deletes the original, its excerpts and its scan records and leaves a tombstone.
 */
const EICAR = String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`;
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);

const localScanner = () => {
  vi.stubEnv(FAKE_SCANNER_ENV, "1");
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
};

async function register(t: any, fileName: string, bytes: Uint8Array | string) {
  const storageId = await t.run((ctx: any) => ctx.storage.store(new Blob([bytes as BlobPart])));
  await t.withIdentity(who("candidate")).mutation(documents.requestUpload as any, {});
  const result = await t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId, fileName });
  return { storageId, ...result };
}
const stored = (t: any, storageId: string) => t.run(async (ctx: any) => (await ctx.storage.get(storageId)) !== null);
const rows = (t: any, table: string) => t.run((ctx: any) => ctx.db.query(table).collect());
const source = (t: any, sourceId: string) => t.run((ctx: any) => ctx.db.get(sourceId));

describe("FS1 screening of uploads", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("with no scanner configured, keeps the upload quarantined: unparsed, private, and the candidate told why", async () => {
    vi.stubEnv(FAKE_SCANNER_ENV, "");
    const { t } = await buildWorld();
    const { storageId, sourceId } = await register(t, "notes.txt", "I shipped the thing.");
    expect(await source(t, sourceId)).toMatchObject({ status: "pending", screening: "quarantined" });
    await t.finishAllScheduledFunctions(() => {});
    expect(await source(t, sourceId)).toMatchObject({ status: "pending", screening: "quarantined", failureMessage: SCREENING_WAITING_MESSAGE });
    expect(await rows(t, "excerpts")).toEqual([]);
    expect(await rows(t, "fileScans")).toEqual([expect.objectContaining({ sourceId, storageId, scanner: "none", result: "unavailable" })]);
    expect(await stored(t, storageId)).toBe(true);
    const listed = await t.withIdentity(who("candidate")).query(sources.list as any, {});
    expect(listed[0]).not.toHaveProperty("storageId");
  });

  describe("on a local test deployment (the fake scanner)", () => {
    beforeEach(localScanner);

    it("parses a clean file, records the scan, and takes the type from the bytes", async () => {
      const { t } = await buildWorld();
      const { storageId, sourceId } = await register(t, "notes.md", "# Notes\n\nI shipped the thing.");
      await t.finishAllScheduledFunctions(() => {});
      expect(await source(t, sourceId)).toMatchObject({ status: "ingested", screening: "clean", documentType: "markdown" });
      expect(await rows(t, "fileScans")).toEqual([expect.objectContaining({ sourceId, storageId, scanner: "fake", result: "clean" })]);
      expect((await rows(t, "excerpts")).length).toBeGreaterThan(0);
    });

    it("fails a source whose original is gone before screening, never releasing or parsing it", async () => {
      const { t } = await buildWorld();
      const { storageId, sourceId } = await register(t, "notes.txt", "I shipped the thing.");
      await t.run((ctx: any) => ctx.storage.delete(storageId));
      await t.finishAllScheduledFunctions(() => {});
      const row = await source(t, sourceId);
      expect(row).toMatchObject({ status: "failed", failureMessage: ORIGINAL_MISSING_MESSAGE });
      expect(row.screening).not.toBe("clean");
      expect(row.storageId).toBeUndefined();
      expect(await rows(t, "fileScans")).toEqual([]);
      expect(await rows(t, "excerpts")).toEqual([]);
      await t.withIdentity(who("candidate")).mutation(sources.remove as any, { sourceId });
      expect(await source(t, sourceId)).toMatchObject({ status: "removed", originalName: "notes.txt" });
    });

    it("removes a source whose stored original is already gone, deleting nothing", async () => {
      const { t } = await buildWorld();
      const { storageId, sourceId } = await register(t, "notes.txt", "I shipped the thing.");
      // A row that still names its file after the file went (as a missing original did before FS1's review fix).
      await t.run((ctx: any) => ctx.storage.delete(storageId));
      expect((await source(t, sourceId)).storageId).toBe(storageId);
      // convex-test ignores a delete of a missing file, so this shows removal succeeds and leaves a clean tombstone; the
      // existence check in sources.remove is what keeps the real backend from throwing (and rolling removal back) here.
      await t.run(async (ctx: any) => { expect(await ctx.db.system.get("_storage", storageId)).toBeNull(); });
      await t.withIdentity(who("candidate")).mutation(sources.remove as any, { sourceId });
      const row = await source(t, sourceId);
      expect(row).toMatchObject({ status: "removed", originalName: "notes.txt" });
      expect(row.storageId).toBeUndefined();
    });

    it("deletes an infected original, records the signature, and never parses it", async () => {
      const { t } = await buildWorld();
      const { storageId, sourceId } = await register(t, "notes.txt", `hello\n${EICAR}`);
      await t.finishAllScheduledFunctions(() => {});
      const row = await source(t, sourceId);
      expect(row).toMatchObject({ status: "failed", failureMessage: DOCUMENT_FAILURE_MESSAGES.infected });
      expect(row.storageId).toBeUndefined();
      expect(await stored(t, storageId)).toBe(false);
      expect(await rows(t, "fileScans")).toEqual([expect.objectContaining({ result: "infected", signature: "EICAR-Test-File" })]);
      expect(await rows(t, "excerpts")).toEqual([]);
    });

    it("deletes a file whose name and bytes disagree, or whose bytes are unsupported, without scanning it", async () => {
      const { t } = await buildWorld();
      const mismatch = await register(t, "cv.pdf", "plain text, not a PDF");
      const archive = await register(t, "a.zip", ZIP);
      await t.finishAllScheduledFunctions(() => {});
      expect(await source(t, mismatch.sourceId)).toMatchObject({ status: "unreadable", failureMessage: DOCUMENT_FAILURE_MESSAGES.type_mismatch });
      expect(await source(t, archive.sourceId)).toMatchObject({ status: "unreadable", failureMessage: DOCUMENT_FAILURE_MESSAGES.unsupported_type });
      for (const { storageId, sourceId } of [mismatch, archive]) {
        expect(await stored(t, storageId)).toBe(false);
        expect((await source(t, sourceId)).storageId).toBeUndefined();
      }
      expect(await rows(t, "fileScans")).toEqual([]);
      expect(await rows(t, "excerpts")).toEqual([]);
    });

    it("discards a screening that finishes after the source was removed, and the removal deletes the original", async () => {
      const { t } = await buildWorld();
      const { storageId, sourceId } = await register(t, "notes.txt", "late");
      expect(await t.withIdentity(who("candidate")).mutation(sources.remove as any, { sourceId })).toBe("removed");
      await t.finishAllScheduledFunctions(() => {});
      expect(await source(t, sourceId)).toMatchObject({ status: "removed" });
      expect(await stored(t, storageId)).toBe(false);
      expect(await rows(t, "fileScans")).toEqual([]);
      expect(await rows(t, "excerpts")).toEqual([]);
    });

    it("removal deletes the original, its excerpts and its scan records, and leaves a tombstone", async () => {
      const { t } = await buildWorld();
      const { storageId, sourceId } = await register(t, "notes.txt", "I shipped the thing.\n\nThen I measured it.");
      await t.finishAllScheduledFunctions(() => {});
      expect((await rows(t, "fileScans")).length).toBe(1);
      expect(await t.withIdentity(who("candidate")).mutation(sources.remove as any, { sourceId })).toBe("removed");
      expect(await stored(t, storageId)).toBe(false);
      expect(await rows(t, "excerpts")).toEqual([]);
      expect(await rows(t, "fileScans")).toEqual([]);
      const tombstone = await source(t, sourceId);
      expect(tombstone).toMatchObject({ status: "removed", originalName: "notes.txt" });
      expect(tombstone.storageId).toBeUndefined();
    });
  });

  describe("a screening applies only to the current quarantined upload it read", () => {
    const infected = { outcome: "infected", scanner: "fake", signature: "EICAR-Test-File" } as const;
    const record = (t: any, candidateId: string, sourceId: any, storageId: any) =>
      t.mutation(internal.candidate.documents.recordScreening, { candidateId, sourceId, generation: 1, storageId, screening: infected });

    it("is discarded for a source already released as clean, and screening never re-reads it", async () => {
      vi.stubEnv(FAKE_SCANNER_ENV, "");
      const { t, ids } = await buildWorld();
      const { storageId, sourceId } = await register(t, "notes.txt", "I shipped the thing.");
      // Released but not parsed yet: still pending, marked clean, with its clean scan.
      await t.run(async (ctx: any) => {
        await ctx.db.patch(sourceId, { screening: "clean" });
        await ctx.db.insert("fileScans", { candidateId: ids.candidate, sourceId, storageId, scanner: "fake", result: "clean", at: 1 });
      });
      expect(await t.query(internal.candidate.documents.getQuarantined, { candidateId: ids.candidate, sourceId, generation: 1 })).toBeNull();
      expect(await record(t, ids.candidate, sourceId, storageId)).toBe("discarded");
      expect(await stored(t, storageId)).toBe(true);
      expect(await source(t, sourceId)).toMatchObject({ status: "pending", screening: "clean", storageId });
      expect(await rows(t, "fileScans")).toHaveLength(1);
    });

    it("is discarded when it names a different stored file", async () => {
      vi.stubEnv(FAKE_SCANNER_ENV, "");
      const { t, ids } = await buildWorld();
      const { storageId, sourceId } = await register(t, "notes.txt", "I shipped the thing.");
      const other: string = await t.run((ctx: any) => ctx.storage.store(new Blob(["other"])));
      expect(await record(t, ids.candidate, sourceId, other)).toBe("discarded");
      expect(await stored(t, other)).toBe(true);
      expect(await stored(t, storageId)).toBe(true);
      expect(await source(t, sourceId)).toMatchObject({ status: "pending", screening: "quarantined", storageId });
      expect(await rows(t, "fileScans")).toEqual([]);
    });
  });

  describe("the parser refuses anything without a clean scan of that same stored file", () => {
    const parse = (t: any, candidateId: string, sourceId: any) => t.action(internal.candidate.documents.parseSource, { candidateId, sourceId, generation: 1 });
    const insert = (t: any, candidateId: string, storageId: any, screening: "quarantined" | "clean" | undefined): Promise<any> =>
      t.run((ctx: any) => ctx.db.insert("sources", { candidateId, kind: "document", status: "pending", fetchGeneration: 1, storageId, byteSize: 5, originalName: "a.txt", documentType: "text", createdAt: 1, ...(screening ? { screening } : {}) }));

    it("discards a quarantined source, one with no screening, and a 'clean' source with no clean scan of its file", async () => {
      const { t, ids } = await buildWorld();
      const storageId = await t.run((ctx: any) => ctx.storage.store(new Blob(["hello"])));
      const other = await t.run((ctx: any) => ctx.storage.store(new Blob(["other"])));
      for (const screening of ["quarantined", undefined] as const) {
        const sourceId = await insert(t, ids.candidate, storageId, screening);
        expect(await parse(t, ids.candidate, sourceId)).toBe("discarded");
      }
      const unscanned = await insert(t, ids.candidate, storageId, "clean");
      expect(await parse(t, ids.candidate, unscanned)).toBe("discarded");
      // A clean scan of a different stored file, and a non-clean scan of this one, don't count.
      await t.run(async (ctx: any) => {
        await ctx.db.insert("fileScans", { candidateId: ids.candidate, sourceId: unscanned, storageId: other, scanner: "fake", result: "clean", at: 1 });
        await ctx.db.insert("fileScans", { candidateId: ids.candidate, sourceId: unscanned, storageId, scanner: "fake", result: "error", at: 2 });
      });
      expect(await parse(t, ids.candidate, unscanned)).toBe("discarded");
      expect(await rows(t, "excerpts")).toEqual([]);
      expect((await source(t, unscanned)).status).toBe("pending");
    });

    it("discards a quarantined source even with a clean scan, and a clean scan recorded for another source", async () => {
      const { t, ids } = await buildWorld();
      const storageId = await t.run((ctx: any) => ctx.storage.store(new Blob(["hello"])));
      const quarantined = await insert(t, ids.candidate, storageId, "quarantined");
      await t.run((ctx: any) => ctx.db.insert("fileScans", { candidateId: ids.candidate, sourceId: quarantined, storageId, scanner: "fake", result: "clean", at: 1 }));
      expect(await parse(t, ids.candidate, quarantined)).toBe("discarded");
      // The same stored file, marked clean on another source: its scan belongs to the first source only.
      const other = await insert(t, ids.candidate, storageId, "clean");
      expect(await parse(t, ids.candidate, other)).toBe("discarded");
      expect(await rows(t, "excerpts")).toEqual([]);
    });

    it("parses once a clean scan of the same stored file exists", async () => {
      const { t, ids } = await buildWorld();
      const storageId = await t.run((ctx: any) => ctx.storage.store(new Blob(["hello"])));
      const sourceId = await insert(t, ids.candidate, storageId, "clean");
      await t.run((ctx: any) => ctx.db.insert("fileScans", { candidateId: ids.candidate, sourceId, storageId, scanner: "fake", result: "clean", at: 1 }));
      expect(await parse(t, ids.candidate, sourceId)).not.toBe("discarded");
      expect((await source(t, sourceId)).status).toBe("ingested");
    });
  });
});
