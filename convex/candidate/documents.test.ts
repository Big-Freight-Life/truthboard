import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildWorld, who } from "../authz/world.test-helper";
import * as documents from "./documents";
import { MAX_DOCUMENT_BYTES, MAX_OPEN_UPLOAD_TICKETS, UPLOAD_TICKET_TTL_MS } from "./documentLimits";
import { consumeOpenTicket, findOpenTicket, isCurrentDocumentSource, parseDocument, sanitizeOriginalName, withinUploadSize } from "./documentLogic";
const outcome = (call: Promise<unknown>) => call.then(() => "ok", (error) => String(error.data ?? error.message));

describe("document upload tickets and parsing", () => {
  it("guards every public upload function for anonymous, recruiter and operator callers", async () => {
    const { t } = await buildWorld();
    for (const identity of [null, "recruiter", "operator"]) {
      const caller = identity ? t.withIdentity(who(identity)) : t;
      expect(await outcome(caller.mutation(documents.requestUpload as any, {}))).toBe("forbidden");
      expect(await outcome(caller.mutation(documents.registerUpload as any, { storageId: "bad", fileName: "a.txt" }))).toBe("forbidden");
    }
  });
  it("refuses registration when this candidate has no open ticket", async () => {
    const { t } = await buildWorld();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["not registered"])));
    expect(await outcome(t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId, fileName: "notes.txt" }))).toBe("upload_ticket_missing");
  });
  it("pins ticket bounds and expires open tickets after one hour", async () => {
    expect(MAX_OPEN_UPLOAD_TICKETS).toBe(5);
    expect(UPLOAD_TICKET_TTL_MS).toBe(3_600_000);
    expect(MAX_DOCUMENT_BYTES).toBe(10 * 1024 * 1024);
    const { t, ids } = await buildWorld(); const caller = t.withIdentity(who("candidate"));
    await t.run(async (ctx) => {
      for (let i = 0; i < 5; i++) await ctx.db.insert("uploadTickets", { candidateId: ids.candidate, createdAt: 1, expiresAt: 2 });
    });
    expect(await outcome(caller.mutation(documents.requestUpload as any, {}))).toBe("ok");
    await t.run(async (ctx) => {
      for (let i = 0; i < 5; i++) await ctx.db.insert("uploadTickets", { candidateId: ids.candidate, createdAt: Date.now(), expiresAt: Date.now() + 3_600_000 });
    });
    expect(await outcome(caller.mutation(documents.requestUpload as any, {}))).toBe("upload_ticket_limit");
    expect(await t.withIdentity(who("candidate2")).mutation(documents.requestUpload as any, {})).toMatch(/^https:/u);
  });
  it("applies source and rolling daily limits before opening tickets", async () => {
    const { t, ids } = await buildWorld(); const caller = t.withIdentity(who("candidate"));
    await t.run(async (ctx) => {
      for (let i = 0; i < 50; i++) await ctx.db.insert("sources", { candidateId: ids.candidate, kind: "document", status: "failed", createdAt: 1 });
    });
    expect(await outcome(caller.mutation(documents.requestUpload as any, {}))).toBe("source_limit_reached");
    const another = await buildWorld();
    await another.t.run(async (ctx) => {
      for (let i = 0; i < 100; i++) await ctx.db.insert("sources", { candidateId: another.ids.candidate, kind: "document", status: "removed", createdAt: Date.now() });
    });
    expect(await outcome(another.t.withIdentity(who("candidate")).mutation(documents.requestUpload as any, {}))).toBe("source_rate_limited");
  });
  it("rejects spoofed file extensions through byte and content detection", async () => {
    const text = (value: string) => new TextEncoder().encode(value);
    expect(await parseDocument(text("%PDF-1.7"))).toMatchObject({ status: "failed", code: "parser_unavailable" });
    for (const bytes of [new Uint8Array([0x4d, 0x5a, 0, 0]), new Uint8Array([0x50, 0x4b, 3, 4]), new Uint8Array([65, 0, 66]), new Uint8Array([0xc3, 0x28])]) {
      expect((await parseDocument(bytes)).status).toBe("unreadable");
    }
    expect(await parseDocument(text("\uFEFF# Markdown\r\nplain <script>data</script>"))).toMatchObject({ status: "ingested", text: "# Markdown\nplain <script>data</script>" });
  });
  it("sanitizes original names without trusting path separators, controls or leading dots", () => {
    expect(sanitizeOriginalName("../.evil\u0000.md")).toBe("evil.md");
    expect(Array.from(sanitizeOriginalName("a".repeat(150))).length).toBe(120);
  });
  it("selects only an unconsumed, unexpired ticket", () => {
    const rows = [{ expiresAt: 100 }, { expiresAt: 101, consumedAt: 1 }, { expiresAt: 99 }];
    expect(findOpenTicket(rows, 100)).toBeUndefined();
    expect(findOpenTicket(rows, 99)).toEqual({ expiresAt: 100 });
  });
  it("consumes exactly one open ticket", async () => {
    const consumed: number[] = [];
    const tickets = [{ id: 1, expiresAt: 100 }, { id: 2, expiresAt: 100 }];
    const picked = await consumeOpenTicket(tickets, 99, async (ticket) => { consumed.push(ticket.id); });
    expect(picked?.id).toBe(1);
    expect(consumed).toEqual([1]);
  });
  it("cleans oversize originals and accepts only current document generations", async () => {
    let deleted = 0;
    expect(await withinUploadSize(11, 10, async () => { deleted++; })).toBe(false);
    expect(deleted).toBe(1);
    expect(await withinUploadSize(10, 10, async () => { deleted++; })).toBe(true);
    expect(deleted).toBe(1);
    const current = { candidateId: "candidate-a", kind: "document", status: "pending", fetchGeneration: 3 };
    expect(isCurrentDocumentSource(current, "candidate-a", 3)).toBe(true);
    expect(isCurrentDocumentSource(current, "candidate-b", 3)).toBe(false);
    expect(isCurrentDocumentSource(current, "candidate-a", 2)).toBe(false);
    expect(isCurrentDocumentSource({ ...current, status: "removed" }, "candidate-a", 3)).toBe(false);
  });
  it("deletes a removed document original and keeps its metadata tombstone", async () => {
    const { t, ids } = await buildWorld();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["original"])));
    const sourceId = await t.run((ctx) => ctx.db.insert("sources", { candidateId: ids.candidate, kind: "document", status: "ingested", storageId, contentHash: "source-hash", byteSize: 8, originalName: "proof.md", documentType: "text", createdAt: 1 }));
    expect(await t.withIdentity(who("candidate")).mutation((await import("./sources")).remove as any, { sourceId })).toBe("removed");
    expect(await t.run(async (ctx) => (await ctx.storage.get(storageId)) !== null)).toBe(false);
    const removed = await t.run((ctx) => ctx.db.get(sourceId));
    expect(removed?.storageId).toBeUndefined();
    expect(removed).toMatchObject({ status: "removed", contentHash: "source-hash", byteSize: 8, originalName: "proof.md" });
  });

  describe("upload through storage", () => {
    // (FS1) A local test deployment, so the fake scanner screens uploads (fileScreening.test.ts covers screening).
    beforeEach(() => { vi.stubEnv("TRUTHBOARD_FAKE_SCANNER", "1"); vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210"); });
    afterEach(() => vi.unstubAllEnvs());
    const upload = async (t: any, name: string, bytes: Uint8Array | string, who_ = "candidate") => {
      const storageId = await t.run((ctx: any) => ctx.storage.store(new Blob([bytes as BlobPart])));
      await t.withIdentity(who(who_)).mutation(documents.requestUpload as any, {});
      return storageId;
    };
    it("registers a text file as a pending document source, records hash and size, and parses it into an ingested source", async () => {
      const { t, ids } = await buildWorld();
      const storageId = await upload(t, "a.txt", "I shipped the thing.\n\nThen I measured it.");
      const result = await t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId, fileName: "../../proof.txt" });
      expect(result.status).toBe("pending");
      await t.finishAllScheduledFunctions(() => {});
      const source = (await t.run((ctx: any) => ctx.db.get(result.sourceId))) as any;
      expect(source).toMatchObject({ candidateId: ids.candidate, kind: "document", status: "ingested", originalName: "proof.txt", byteSize: 41, fetchGeneration: 1 });
      expect(typeof source.contentHash).toBe("string");
      expect(source.contentHash.length).toBeGreaterThan(20);
      const excerpts = (await t.run((ctx: any) => ctx.db.query("excerpts").collect())) as any[];
      expect(excerpts.map((e: any) => e.text)).toEqual(["I shipped the thing.", "Then I measured it."]);
    });
    it("marks a PDF as failed (parser not available yet) without storing text, and keeps the original private", async () => {
      const { t } = await buildWorld();
      const storageId = await upload(t, "a.pdf", "%PDF-1.7 not really");
      const { sourceId } = await t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId, fileName: "a.pdf" });
      await t.finishAllScheduledFunctions(() => {});
      const source = (await t.run((ctx: any) => ctx.db.get(sourceId))) as any;
      expect(source).toMatchObject({ status: "failed", failureMessage: "PDF uploads are not available yet." });
      expect(await t.run((ctx: any) => ctx.db.query("excerpts").collect())).toEqual([]);
    });
    it("rejects an upload with no ticket and one oversized original, and deletes the oversized file", async () => {
      const { t } = await buildWorld();
      const noTicket = await t.run((ctx: any) => ctx.storage.store(new Blob(["x"])));
      expect(await outcome(t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId: noTicket, fileName: "a.txt" }))).toBe("upload_ticket_missing");
      const big = await upload(t, "big.txt", new Uint8Array(MAX_DOCUMENT_BYTES + 1).fill(97));
      expect(await t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId: big, fileName: "big.txt" }).catch((e: any) => `threw:${String(e.data ?? e.message)}`)).toEqual({ status: "rejected", reason: "file_too_large" });
      expect(await t.run((ctx: any) => ctx.db.query("sources").collect())).toEqual([]);
      expect(await t.run(async (ctx: any) => (await ctx.storage.get(big)) !== null)).toBe(false);
    });
    it("never registers a stored file twice, for the same or another candidate, and never deletes it", async () => {
      const { t } = await buildWorld();
      const storageId = await upload(t, "a.txt", "mine");
      await t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId, fileName: "a.txt" });
      await t.withIdentity(who("candidate2")).mutation(documents.requestUpload as any, {});
      expect(await outcome(t.withIdentity(who("candidate2")).mutation(documents.registerUpload as any, { storageId, fileName: "a.txt" }))).toBe("storage_id_already_registered");
      await t.withIdentity(who("candidate")).mutation(documents.requestUpload as any, {});
      expect(await outcome(t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId, fileName: "a.txt" }))).toBe("storage_id_already_registered");
      expect(await t.run(async (ctx: any) => (await ctx.storage.get(storageId)) !== null)).toBe(true);
    });
    it("discards a parse that finishes after the source was removed", async () => {
      const { t, ids } = await buildWorld();
      const storageId = await upload(t, "a.txt", "late result");
      const { sourceId } = await t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId, fileName: "a.txt" });
      await t.withIdentity(who("candidate")).mutation((await import("./sources")).remove as any, { sourceId });
      const { internal } = await import("../_generated/api");
      const applied = await t.mutation(internal.candidate.sources.applyIngestion, { candidateId: ids.candidate, sourceId, generation: 1, status: "ingested", text: "late result", snapshotHash: "h" });
      expect(applied).toBe("discarded");
      expect(await t.run((ctx: any) => ctx.db.query("excerpts").collect())).toEqual([]);
      expect(((await t.run((ctx: any) => ctx.db.get(sourceId))) as any).status).toBe("removed");
    });
    it("never lists the storage id to the candidate", async () => {
      const { t } = await buildWorld();
      const storageId = await upload(t, "a.txt", "hello");
      await t.withIdentity(who("candidate")).mutation(documents.registerUpload as any, { storageId, fileName: "a.txt" });
      const rows = await t.withIdentity(who("candidate")).query((await import("./sources")).list as any, {});
      expect(rows).toHaveLength(1);
      expect("storageId" in rows[0]).toBe(false);
    });
  });
});
