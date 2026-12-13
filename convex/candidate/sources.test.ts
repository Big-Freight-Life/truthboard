import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { buildWorld, who } from "../authz/world.test-helper";
import { MAX_NEW_SOURCES_PER_DAY, PENDING_TIMEOUT_MS, REFRESH_COOLDOWN_MS } from "./sourceLimits";
import * as sources from "./sources";
import * as excerpts from "./excerpts";
import { resolveWorkDate as resolveCore } from "@truthboard/core";

const result = (p: Promise<unknown>) => p.then(() => "ok", (e) => String(e.data ?? e.message));

describe("candidate sources, excerpts and work dates", () => {
  it("guards list and date resolution for anonymous, recruiter and operator sessions", async () => {
    const { t, ids } = await buildWorld();
    const sourceId = await t.run((ctx) => ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "pending", url: "https://example.com/", fetchGeneration: 1, createdAt: 1 }));
    for (const identity of [null, "recruiter", "operator"]) {
      const caller = identity ? t.withIdentity(who(identity)) : t;
      for (const fn of [sources.list, excerpts.list]) expect(await result(caller.query(fn as any, {}))).toBe("forbidden");
      expect(await result(caller.mutation(sources.addLink as any, { url: "https://example.com" }))).toBe("forbidden");
      expect(await result(caller.mutation(sources.remove as any, { sourceId }))).toBe("forbidden");
      expect(await result(caller.query(sources.resolveWorkDate as any, { candidates: [], now: 0 }))).toBe("forbidden");
    }
  });

  it("returns only the signed-in candidate's rows and resolves dates with core while self access remains open", async () => {
    const { t, ids } = await buildWorld();
    await t.run(async (ctx) => {
      const sourceId = await ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "ingested", createdAt: 1 });
      await ctx.db.insert("excerpts", { candidateId: ids.candidate, sourceId, text: "secret", location: "p", snapshotHash: "snapshot", dateCandidates: [], effectiveDate: null, createdAt: 1 });
      await ctx.db.patch(ids.company, { status: "suspended" });
      const settings = (await ctx.db.query("candidateSettings").collect()).find((row) => row.userId === ids.candidate)!;
      await ctx.db.patch(settings._id, { visible: false });
      await ctx.db.insert("blocks", { candidateId: ids.candidate, companyId: ids.company });
    });
    const first = t.withIdentity(who("candidate"));
    const second = t.withIdentity(who("candidate2"));
    expect(await first.query(sources.list as any, {})).toHaveLength(1);
    expect(await first.query(excerpts.list as any, {})).toHaveLength(1);
    expect(await second.query(sources.list as any, {})).toEqual([]);
    expect(await second.query(excerpts.list as any, {})).toEqual([]);
    const candidates = [{ kind: "source_work" as const, date: new Date("2024-01-02T00:00:00Z").getTime() }];
    const actual = await first.query(sources.resolveWorkDate as any, { candidates, now: new Date("2024-02-01T00:00:00Z").getTime() });
    expect(actual.date).toBe(resolveCore([{ kind: "source_work", date: new Date(candidates[0]!.date) }], new Date("2024-02-01T00:00:00Z" )).date!.getTime());
  });

  it("never returns storage ids in source list for any source kind", async () => {
    const { t, ids } = await buildWorld();
    await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["private original"]));
      for (const kind of ["link", "document"] as const) await ctx.db.insert("sources", { candidateId: ids.candidate, kind, status: "ingested", storageId, contentHash: "hash", byteSize: 12, originalName: "proof.txt", createdAt: 1 });
    });
    const listed = await t.withIdentity(who("candidate")).query(sources.list as any, {});
    expect(listed).toHaveLength(2);
    expect(JSON.stringify(listed)).not.toContain("storageId");
    expect(listed.every((row: any) => !("storageId" in row))).toBe(true);
  });

  it("validates links before insertion and scopes removal to the signed-in candidate", async () => {
    const { t, ids } = await buildWorld();
    const first = t.withIdentity(who("candidate"));
    const second = t.withIdentity(who("candidate2"));
    expect(await result(first.mutation(sources.addLink as any, { url: "http://example.com" }))).toBe("invalid_url");
    const sourceId = await t.run((ctx) => ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "pending", url: "https://example.com/", fetchGeneration: 1, createdAt: 1 }));
    expect(await result(second.mutation(sources.remove as any, { sourceId }))).toBe("not_found");
    expect(await first.mutation(sources.remove as any, { sourceId })).toBe("removed");
    expect((await first.query(sources.list as any, {})).find((row: any) => row._id === sourceId)?.status).toBe("removed");
  });

  it("removal invalidates approved receipts and a removed in-flight source stores nothing", async () => {
    const { t, ids } = await buildWorld();
    const rows = await t.run(async (ctx) => {
      const sourceId = await ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "ingested", url: "https://example.com/", createdAt: 1 });
      const excerptId = await ctx.db.insert("excerpts", { candidateId: ids.candidate, sourceId, text: "evidence", location: "p1", snapshotHash: "hash", dateCandidates: [], effectiveDate: null, createdAt: 1 });
      const receiptId = await ctx.db.insert("receipts", { candidateId: ids.candidate, sourceId, excerptIds: [excerptId], version: 1, state: "approved", claim: "claim", viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 });
      return { sourceId, excerptId, receiptId };
    });
    const caller = t.withIdentity(who("candidate"));
    expect(await caller.mutation(sources.remove as any, { sourceId: rows.sourceId })).toBe("removed");
    const state = await t.run(async (ctx) => ({ source: await ctx.db.get(rows.sourceId), excerpt: await ctx.db.get(rows.excerptId), receipt: await ctx.db.get(rows.receiptId) }));
    expect(state.source?.status).toBe("removed");
    expect(state.excerpt).toBeNull();
    expect(state.receipt?.state).toBe("invalidated");
    expect(await t.mutation(sources.applyIngestion as any, { generation: 1, candidateId: ids.candidate, sourceId: rows.sourceId, status: "ingested", text: "must not persist", snapshotHash: "later" })).toBe("discarded");
    expect(await caller.query(excerpts.list as any, {})).toEqual([]);
  });

  it("removing a source invalidates suggested and approved receipts but leaves rejected and withdrawn ones", async () => {
    const { t, ids } = await buildWorld();
    const sourceId = await t.run((ctx) => ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "ingested", url: "https://example.com/", createdAt: 1 }));
    const states = ["approved", "suggested", "rejected", "withdrawn"] as const;
    const receipts = await t.run(async (ctx) => Promise.all(states.map((state) =>
      ctx.db.insert("receipts", { candidateId: ids.candidate, sourceId, excerptIds: [], version: 1, state, claim: state, viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 }))));
    await t.withIdentity(who("candidate")).mutation(sources.remove as any, { sourceId });
    const after = await t.run(async (ctx) => Promise.all(receipts.map(async (id) => (await ctx.db.get(id))?.state)));
    expect(after).toEqual(["invalidated", "invalidated", "rejected", "withdrawn"]);
  });

  it("enforces the per-candidate source cap", async () => {
    const { t, ids } = await buildWorld();
    await t.run(async (ctx) => {
      for (let i = 0; i < 50; i++) await ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "failed", url: `https://example.com/${i}`, createdAt: i });
    });
    const caller = t.withIdentity(who("candidate"));
    expect(await result(caller.mutation(sources.addLink as any, { url: "https://example.com/new" }))).toBe("source_limit_reached");
  });

  it("counts only the owner's sources against the cap", async () => {
    const { t, ids } = await buildWorld();
    await t.run(async (ctx) => {
      for (let i = 0; i < 49; i++) await ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "failed", createdAt: i });
      await ctx.db.insert("sources", { candidateId: ids.otherCandidate, kind: "link", status: "failed", createdAt: 1 });
    });
    expect(await result(t.withIdentity(who("candidate")).mutation(sources.addLink as any, { url: "https://example.com/last" }))).toBe("ok");
  });

  it("applies one ingestion snapshot and invalidates dependent approvals", async () => {
    const { t, ids } = await buildWorld();
    const fixture = await t.run(async (ctx) => {
      const sourceId = await ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "pending", fetchGeneration: 1, createdAt: 1 });
      const excerptId = await ctx.db.insert("excerpts", { candidateId: ids.candidate, sourceId, text: "old", location: "p1", snapshotHash: "old", dateCandidates: [], effectiveDate: null, createdAt: 1 });
      const receiptId = await ctx.db.insert("receipts", { candidateId: ids.candidate, sourceId, excerptIds: [excerptId], version: 1, state: "approved", claim: "claim", viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 });
      return { sourceId, receiptId };
    });
    const args = { generation: 1, candidateId: ids.candidate, sourceId: fixture.sourceId, status: "ingested" as const, text: "first paragraph\n\nsecond paragraph", snapshotHash: "fresh" };
    expect(await t.mutation(sources.applyIngestion as any, args)).toBe("ingested");
    expect(await t.mutation(sources.applyIngestion as any, args)).toBe("discarded");
    const state = await t.run(async (ctx) => ({ excerpts: await ctx.db.query("excerpts").withIndex("by_source", (q) => q.eq("sourceId", fixture.sourceId)).collect(), receipt: await ctx.db.get(fixture.receiptId) }));
    expect(state.excerpts.map((row) => row.text)).toEqual(["first paragraph", "second paragraph"]);
    expect(state.receipt?.state).toBe("invalidated");
  });

  it("caps excerpt count, excerpt length and total stored text", async () => {
    const { t, ids } = await buildWorld();
    const makePending = () => t.run((ctx) => ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "pending", fetchGeneration: 1, createdAt: 1 }));
    const countSource = await makePending();
    expect(await t.mutation(sources.applyIngestion as any, { generation: 1, candidateId: ids.candidate, sourceId: countSource, status: "ingested", text: Array.from({ length: 201 }, () => "x").join("\n\n"), snapshotHash: "count" })).toBe("ingested");
    const countRows = await t.run((ctx) => ctx.db.query("excerpts").withIndex("by_source", (q) => q.eq("sourceId", countSource)).collect());
    expect(countRows).toHaveLength(200);

    const sizeSource = await makePending();
    const largeText = Array.from({ length: 70 }, () => "a".repeat(8_001)).join("\n\n");
    expect(await t.mutation(sources.applyIngestion as any, { generation: 1, candidateId: ids.candidate, sourceId: sizeSource, status: "ingested", text: largeText, snapshotHash: "size" })).toBe("ingested");
    const sizeRows = await t.run((ctx) => ctx.db.query("excerpts").withIndex("by_source", (q) => q.eq("sourceId", sizeSource)).collect());
    expect(Math.max(...sizeRows.map((row) => row.text.length))).toBeLessThanOrEqual(8_000);
    expect(sizeRows.reduce((sum, row) => sum + row.text.length, 0)).toBe(500_000);
  });

  it("does not count removed sources against the cap", async () => {
    const { t, ids } = await buildWorld();
    await t.run(async (ctx) => {
      for (let i = 0; i < 50; i++) await ctx.db.insert("sources", { candidateId: ids.candidate, kind: "link", status: "removed", url: `https://example.com/${i}`, createdAt: i });
    });
    expect(await result(t.withIdentity(who("candidate")).mutation(sources.addLink as any, { url: "https://example.com/new" }))).toBe("ok");
  });
});

describe("applying a fetch result", () => {
  const pending = (w: Awaited<ReturnType<typeof buildWorld>>, over: Record<string, unknown> = {}) =>
    w.t.run((ctx) => ctx.db.insert("sources", { candidateId: w.ids.candidate, kind: "link", status: "pending", url: "https://example.com/", fetchGeneration: 1, createdAt: 1, ...over } as any));
  const apply = (w: Awaited<ReturnType<typeof buildWorld>>, args: Record<string, unknown>) => w.t.mutation(sources.applyIngestion as any, { generation: 1, ...args } as any);

  it("records a failure or unreadable result with its candidate-visible message", async () => {
    const w = await buildWorld();
    const failed = await pending(w);
    const unreadable = await pending(w);
    expect(await apply(w, { candidateId: w.ids.candidate, sourceId: failed, status: "failed", message: "The page took too long to respond. Try again later." })).toBe("failed");
    expect(await apply(w, { candidateId: w.ids.candidate, sourceId: unreadable, status: "unreadable", message: "This link is not a readable text page." })).toBe("unreadable");
    const rows = await w.t.run(async (ctx) => [await ctx.db.get(failed), await ctx.db.get(unreadable)]);
    expect(rows.map((r) => [r?.status, r?.failureMessage])).toEqual([
      ["failed", "The page took too long to respond. Try again later."],
      ["unreadable", "This link is not a readable text page."],
    ]);
    expect(await w.t.run((ctx) => ctx.db.query("excerpts").collect())).toEqual([]);
  });

  it("never ends in a silent success: a failure with no message still gets a visible one", async () => {
    const w = await buildWorld();
    const id = await pending(w);
    await apply(w, { candidateId: w.ids.candidate, sourceId: id, status: "failed" });
    expect(((await w.t.run((ctx) => ctx.db.get(id))) as any).failureMessage.length).toBeGreaterThan(10);
  });

  it("treats an 'ingested' result that carries no text as a failure, not a success", async () => {
    const w = await buildWorld();
    const id = await pending(w);
    expect(await apply(w, { candidateId: w.ids.candidate, sourceId: id, status: "ingested" })).toBe("failed");
    const row = (await w.t.run((ctx) => ctx.db.get(id)))!;
    expect(row.status).toBe("failed");
    expect(row.failureMessage).toBeTruthy();
    expect(await w.t.run((ctx) => ctx.db.query("excerpts").collect())).toEqual([]);
  });

  it("discards foreign or settled results and accepts a pending document source", async () => {
    const w = await buildWorld();
    const mine = await pending(w);
    const doc = await pending(w, { kind: "document" });
    const otherKind = await pending(w, { kind: "github" });
    const done = await pending(w, { status: "ingested" });
    const text = { status: "ingested", text: "some text", snapshotHash: "h" };
    expect(await apply(w, { candidateId: w.ids.otherCandidate, sourceId: mine, ...text })).toBe("discarded");
    expect(await apply(w, { candidateId: w.ids.candidate, sourceId: doc, ...text })).toBe("ingested");
    expect(await apply(w, { candidateId: w.ids.candidate, sourceId: otherKind, ...text })).toBe("discarded");
    expect(await apply(w, { candidateId: w.ids.candidate, sourceId: done, ...text })).toBe("discarded");
    expect((await w.t.run((ctx) => ctx.db.get(mine)))?.status).toBe("pending");
    expect((await w.t.run((ctx) => ctx.db.query("excerpts").collect())).filter((excerpt) => excerpt.sourceId === doc)).toHaveLength(1);
  });

  it("a result whose text has no paragraph left is unreadable and stores nothing", async () => {
    const w = await buildWorld();
    const id = await pending(w);
    expect(await apply(w, { candidateId: w.ids.candidate, sourceId: id, status: "ingested", text: " \n\n  \n\n ", snapshotHash: "h" })).toBe("unreadable");
    expect((await w.t.run((ctx) => ctx.db.get(id)))?.status).toBe("unreadable");
    expect(await w.t.run((ctx) => ctx.db.query("excerpts").collect())).toEqual([]);
  });

  it("stores each paragraph as a located excerpt that carries the snapshot hash", async () => {
    const w = await buildWorld();
    const id = await pending(w);
    await apply(w, { candidateId: w.ids.candidate, sourceId: id, status: "ingested", text: "first\n\nsecond\n\nthird", snapshotHash: "snap-1" });
    const rows = await w.t.run((ctx) => ctx.db.query("excerpts").withIndex("by_source", (q) => q.eq("sourceId", id)).collect());
    expect(rows.map((r) => [r.location, r.text, r.snapshotHash, r.candidateId])).toEqual([
      ["p1", "first", "snap-1", w.ids.candidate], ["p2", "second", "snap-1", w.ids.candidate], ["p3", "third", "snap-1", w.ids.candidate],
    ]);
    expect((await w.t.run((ctx) => ctx.db.get(id)))).toMatchObject({ status: "ingested", snapshotHash: "snap-1" });
  });

  it("only invalidates receipts that were suggested or approved; rejected and withdrawn ones stay as they are", async () => {
    const w = await buildWorld();
    const sourceId = await pending(w);
    const states = ["approved", "suggested", "rejected", "withdrawn"] as const;
    const ids = await w.t.run(async (ctx) => Promise.all(states.map((state) =>
      ctx.db.insert("receipts", { candidateId: w.ids.candidate, sourceId, excerptIds: [], version: 1, state, claim: state, viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 }))));
    await apply(w, { candidateId: w.ids.candidate, sourceId, status: "ingested", text: "a paragraph", snapshotHash: "new" });
    const after = await w.t.run(async (ctx) => Promise.all(ids.map(async (id) => (await ctx.db.get(id))?.state)));
    expect(after).toEqual(["invalidated", "invalidated", "rejected", "withdrawn"]);
  });
});

describe("refresh", () => {
  const ingestedWithReceipt = async (w: Awaited<ReturnType<typeof buildWorld>>, status = "ingested") =>
    w.t.run(async (ctx) => {
      const sourceId = await ctx.db.insert("sources", { candidateId: w.ids.candidate, kind: "link", status: status as any, url: "https://example.com/", snapshotHash: "same", fetchGeneration: 1, createdAt: 1 });
      const excerptId = await ctx.db.insert("excerpts", { candidateId: w.ids.candidate, sourceId, text: "old text", location: "p1", snapshotHash: "same", dateCandidates: [], effectiveDate: null, createdAt: 1 });
      const receiptId = await ctx.db.insert("receipts", { candidateId: w.ids.candidate, sourceId, excerptIds: [excerptId], version: 1, state: "approved", claim: "c", viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 });
      return { sourceId, excerptId, receiptId };
    });
  const refresh = (w: Awaited<ReturnType<typeof buildWorld>>, name: string, sourceId: unknown) =>
    result(w.t.withIdentity(who(name)).mutation(sources.refresh as any, { sourceId } as any));

  it("puts an ingested, failed, unreadable or stale source back to pending and clears its failure message", async () => {
    for (const status of ["ingested", "failed", "unreadable", "stale"]) {
      const w = await buildWorld();
      const { sourceId } = await ingestedWithReceipt(w, status);
      await w.t.run((ctx) => ctx.db.patch(sourceId, { failureMessage: "old failure" }));
      expect(await refresh(w, "candidate", sourceId), status).toBe("ok");
      const row = (await w.t.run((ctx) => ctx.db.get(sourceId)))!;
      expect([row.status, row.failureMessage]).toEqual(["pending", undefined]);
    }
  });

  it("refuses a pending or removed source, another candidate's source, and non-candidates, changing nothing", async () => {
    const w = await buildWorld();
    const { sourceId } = await ingestedWithReceipt(w, "pending");
    await w.t.run((ctx) => ctx.db.patch(sourceId, { fetchRequestedAt: Date.now() }));
    const removed = (await ingestedWithReceipt(w, "removed")).sourceId;
    expect(await refresh(w, "candidate", sourceId)).toBe("invalid_state");
    expect(await refresh(w, "candidate", removed)).toBe("invalid_state");
    const live = (await ingestedWithReceipt(w)).sourceId;
    expect(await refresh(w, "candidate2", live)).toBe("not_found");
    for (const name of ["recruiter", "operator"]) expect(await refresh(w, name, live)).toBe("forbidden");
    expect((await w.t.run((ctx) => ctx.db.get(live)))?.status).toBe("ingested");
  });

  it("refuses to refresh a source that is not a link, even when it has a url", async () => {
    const w = await buildWorld();
    const id = await w.t.run((ctx) => ctx.db.insert("sources", { candidateId: w.ids.candidate, kind: "document", status: "ingested", url: "https://example.com/doc", createdAt: 1 }));
    expect(await refresh(w, "candidate", id)).toBe("invalid_state");
    expect((await w.t.run((ctx) => ctx.db.get(id)))?.status).toBe("ingested");
  });

  it("an unchanged page keeps its excerpts and approved receipts", async () => {
    const w = await buildWorld();
    const { sourceId, excerptId, receiptId } = await ingestedWithReceipt(w);
    await refresh(w, "candidate", sourceId);
    expect(await w.t.mutation(sources.applyIngestion as any, { generation: 2, candidateId: w.ids.candidate, sourceId, status: "ingested", text: "old text", snapshotHash: "same" })).toBe("ingested");
    expect((await w.t.run((ctx) => ctx.db.get(receiptId)))?.state).toBe("approved");
    expect(await w.t.run((ctx) => ctx.db.get(excerptId))).not.toBeNull();
    expect((await w.t.run((ctx) => ctx.db.get(sourceId)))?.status).toBe("ingested");
  });

  it("re-runs the proposer only for a new snapshot: refreshing an unchanged page schedules no proposal", async () => {
    const proposals = (w: Awaited<ReturnType<typeof buildWorld>>) => w.t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter((job) => job.name.includes("proposeForSource")).length);
    const w = await buildWorld();
    const { sourceId } = await ingestedWithReceipt(w);
    await refresh(w, "candidate", sourceId);
    expect(await w.t.mutation(sources.applyIngestion as any, { generation: 2, candidateId: w.ids.candidate, sourceId, status: "ingested", text: "old text", snapshotHash: "same" })).toBe("ingested");
    expect(await proposals(w)).toBe(0);
    await w.t.run((ctx) => ctx.db.patch(sourceId, { status: "pending", fetchGeneration: 3 })); // a later fetch, past the refresh cooldown
    expect(await w.t.mutation(sources.applyIngestion as any, { generation: 3, candidateId: w.ids.candidate, sourceId, status: "ingested", text: "brand new text", snapshotHash: "different" })).toBe("ingested");
    expect(await proposals(w)).toBe(1);
  });

  it("a changed page replaces the excerpts and invalidates dependent receipts", async () => {
    const w = await buildWorld();
    const { sourceId, excerptId, receiptId } = await ingestedWithReceipt(w);
    await refresh(w, "candidate", sourceId);
    await w.t.mutation(sources.applyIngestion as any, { generation: 2, candidateId: w.ids.candidate, sourceId, status: "ingested", text: "brand new text", snapshotHash: "different" });
    expect((await w.t.run((ctx) => ctx.db.get(receiptId)))?.state).toBe("invalidated");
    expect(await w.t.run((ctx) => ctx.db.get(excerptId))).toBeNull();
    const fresh = await w.t.run((ctx) => ctx.db.query("excerpts").withIndex("by_source", (q) => q.eq("sourceId", sourceId)).collect());
    expect(fresh.map((e) => e.text)).toEqual(["brand new text"]);
  });

  it("a failed refresh leaves the earlier excerpts and approved receipts alone", async () => {
    const w = await buildWorld();
    const { sourceId, excerptId, receiptId } = await ingestedWithReceipt(w);
    await refresh(w, "candidate", sourceId);
    await w.t.mutation(sources.applyIngestion as any, { generation: 2, candidateId: w.ids.candidate, sourceId, status: "failed", message: "The page took too long to respond. Try again later." });
    expect((await w.t.run((ctx) => ctx.db.get(receiptId)))?.state).toBe("approved");
    expect(await w.t.run((ctx) => ctx.db.get(excerptId))).not.toBeNull();
    expect((await w.t.run((ctx) => ctx.db.get(sourceId)))?.status).toBe("failed");
  });

  it("refresh bumps the fetch generation and records when the fetch was requested", async () => {
    const w = await buildWorld();
    const { sourceId } = await ingestedWithReceipt(w);
    const before = Date.now();
    await refresh(w, "candidate", sourceId);
    const row = (await w.t.run((ctx) => ctx.db.get(sourceId)))!;
    expect(row.fetchGeneration).toBe(2);
    expect(row.fetchRequestedAt ?? -1).toBeGreaterThanOrEqual(before);
  });

  it("refuses a second refresh inside the cooldown, and allows one exactly at the cooldown", async () => {
    const w = await buildWorld();
    const { sourceId } = await ingestedWithReceipt(w);
    await w.t.run((ctx) => ctx.db.patch(sourceId, { fetchRequestedAt: Date.now() - (REFRESH_COOLDOWN_MS - 5_000) }));
    expect(await refresh(w, "candidate", sourceId)).toBe("refresh_too_soon");
    expect((await w.t.run((ctx) => ctx.db.get(sourceId)))?.status).toBe("ingested");
    await w.t.run((ctx) => ctx.db.patch(sourceId, { fetchRequestedAt: Date.now() - REFRESH_COOLDOWN_MS - 1_000 }));
    expect(await refresh(w, "candidate", sourceId)).toBe("ok");
  });

  it("a source stuck pending can be refreshed after the timeout, but not before", async () => {
    const w = await buildWorld();
    const { sourceId } = await ingestedWithReceipt(w, "pending");
    await w.t.run((ctx) => ctx.db.patch(sourceId, { fetchRequestedAt: Date.now() - (PENDING_TIMEOUT_MS - 10_000) }));
    expect(await refresh(w, "candidate", sourceId)).toBe("invalid_state");
    await w.t.run((ctx) => ctx.db.patch(sourceId, { fetchRequestedAt: Date.now() - PENDING_TIMEOUT_MS - 1_000 }));
    expect(await refresh(w, "candidate", sourceId)).toBe("ok");
    expect((await w.t.run((ctx) => ctx.db.get(sourceId)))?.fetchGeneration).toBe(2);
  });
});

describe("fetch generations", () => {
  it("addLink starts generation 1 and records the request time", async () => {
    const w = await buildWorld();
    const before = Date.now();
    const id = (await w.t.withIdentity(who("candidate")).mutation(sources.addLink as any, { url: "https://example.com/a" })) as Id<"sources">;
    const row = (await w.t.run((ctx) => ctx.db.get(id)))!;
    expect([row.status, row.fetchGeneration]).toEqual(["pending", 1]);
    expect(row.fetchRequestedAt ?? -1).toBeGreaterThanOrEqual(before);
  });

  it("discards a late result from an older fetch and applies the current one", async () => {
    const w = await buildWorld();
    const id = await w.t.run((ctx) => ctx.db.insert("sources", { candidateId: w.ids.candidate, kind: "link", status: "pending", url: "https://example.com/", fetchGeneration: 2, createdAt: 1 }));
    const args = { candidateId: w.ids.candidate, sourceId: id, status: "ingested", text: "fresh", snapshotHash: "h" };
    expect(await w.t.mutation(sources.applyIngestion as any, { ...args, generation: 1, text: "stale" } as any)).toBe("discarded");
    expect(await w.t.mutation(sources.applyIngestion as any, { ...args, generation: 3 } as any)).toBe("discarded");
    expect((await w.t.run((ctx) => ctx.db.get(id)))?.status).toBe("pending");
    expect(await w.t.run((ctx) => ctx.db.query("excerpts").collect())).toEqual([]);
    expect(await w.t.mutation(sources.applyIngestion as any, { ...args, generation: 2 } as any)).toBe("ingested");
    expect((await w.t.run((ctx) => ctx.db.query("excerpts").collect())).map((e) => e.text)).toEqual(["fresh"]);
  });

  it("a source with no recorded generation accepts nothing", async () => {
    const w = await buildWorld();
    const id = await w.t.run((ctx) => ctx.db.insert("sources", { candidateId: w.ids.candidate, kind: "link", status: "pending", url: "https://example.com/", createdAt: 1 }));
    expect(await w.t.mutation(sources.applyIngestion as any, { generation: 0, candidateId: w.ids.candidate, sourceId: id, status: "ingested", text: "x", snapshotHash: "h" } as any)).toBe("discarded");
    expect((await w.t.run((ctx) => ctx.db.get(id)))?.status).toBe("pending");
  });
});

describe("new source rate", () => {
  const seed = (w: Awaited<ReturnType<typeof buildWorld>>, count: number, over: Record<string, unknown>) =>
    w.t.run(async (ctx) => { for (let i = 0; i < count; i++) await ctx.db.insert("sources", { candidateId: w.ids.candidate, kind: "link", url: `https://example.com/${i}`, ...over } as any); });

  it("limits how many sources a candidate can create per day, counting removed ones, so add and remove cannot loop fetches", async () => {
    const w = await buildWorld();
    await seed(w, MAX_NEW_SOURCES_PER_DAY, { status: "removed", createdAt: Date.now() - 3_600_000 });
    expect(await result(w.t.withIdentity(who("candidate")).mutation(sources.addLink as any, { url: "https://example.com/new" }))).toBe("source_rate_limited");
  });

  it("does not count sources created more than a day ago or by someone else", async () => {
    const w = await buildWorld();
    await seed(w, MAX_NEW_SOURCES_PER_DAY, { status: "removed", createdAt: Date.now() - 25 * 3_600_000 });
    await w.t.run(async (ctx) => { for (let i = 0; i < 5; i++) await ctx.db.insert("sources", { candidateId: w.ids.otherCandidate, kind: "link", status: "removed", createdAt: Date.now() } as any); });
    expect(await result(w.t.withIdentity(who("candidate")).mutation(sources.addLink as any, { url: "https://example.com/new" }))).toBe("ok");
  });

  it("allows exactly one below the daily limit", async () => {
    const w = await buildWorld();
    await seed(w, MAX_NEW_SOURCES_PER_DAY - 1, { status: "removed", createdAt: Date.now() - 1_000 });
    expect(await result(w.t.withIdentity(who("candidate")).mutation(sources.addLink as any, { url: "https://example.com/last" }))).toBe("ok");
  });
});

describe("provisional bounds", () => {
  it("are pinned so changing one is a deliberate decision (Ray confirms these values)", () => {
    expect(REFRESH_COOLDOWN_MS).toBe(60_000);
    expect(PENDING_TIMEOUT_MS).toBe(300_000);
    expect(MAX_NEW_SOURCES_PER_DAY).toBe(100);
    expect(PENDING_TIMEOUT_MS).toBeGreaterThan(REFRESH_COOLDOWN_MS);
  });
});
