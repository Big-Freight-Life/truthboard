import { afterEach, describe, expect, it, vi } from "vitest";
import { buildWorld, who } from "../authz/world.test-helper";
import * as documents from "./documents";
import { SCREENING_WAITING_MESSAGE } from "./documentLimits";
import { FAKE_SCANNER_ENV } from "./fileSafety";

/**
 * (FS1) A scheduled screening that throws is not retried by Convex, so the action records it as a scanner error: the
 * upload stays quarantined (never clean, never parsed) and the candidate sees the waiting message. The throw stands in
 * for any failure after the source is known: reading the file, its bytes, the scanner or the type check.
 */
vi.mock("./fileSafety", async (original) => ({
  ...(await original<typeof import("./fileSafety")>()),
  screenUpload: vi.fn(async () => { throw new Error("storage read failed"); }),
}));

const rows = (t: any, table: string) => t.run((ctx: any) => ctx.db.query(table).collect());

describe("FS1 screening that throws", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("records a scanner error and keeps the upload quarantined, unparsed and stored", async () => {
    vi.stubEnv(FAKE_SCANNER_ENV, "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    const { t } = await buildWorld();
    const storageId = await t.run((ctx: any) => ctx.storage.store(new Blob(["I shipped the thing."])));
    await t.withIdentity(who("candidate")).mutation(documents.requestUpload as any, {});
    const { sourceId } = await t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId, fileName: "notes.txt" });
    await t.finishAllScheduledFunctions(() => {});
    expect(await t.run((ctx: any) => ctx.db.get(sourceId))).toMatchObject({ status: "pending", screening: "quarantined", storageId, failureMessage: SCREENING_WAITING_MESSAGE });
    expect(await rows(t, "fileScans")).toEqual([expect.objectContaining({ sourceId, storageId, scanner: "fake", result: "error" })]);
    expect(await rows(t, "excerpts")).toEqual([]);
    expect(await t.run(async (ctx: any) => (await ctx.storage.get(storageId)) !== null)).toBe(true);
  });
});
