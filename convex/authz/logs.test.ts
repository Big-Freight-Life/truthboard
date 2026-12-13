import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { modules } from "../test.setup";
import { GENESIS_HASH, appendAccess, appendAudit, verifyChain } from "./logs";

const make = () => convexTest(schema, modules);

async function seed(t: ReturnType<typeof make>) {
  return t.run(async (ctx) => {
    const operatorId = await ctx.db.insert("users", { tokenIdentifier: "i|op", role: "operator", createdAt: 1 });
    const candidateId = await ctx.db.insert("users", { tokenIdentifier: "i|cand", role: "candidate", createdAt: 1 });
    const recruiterId = await ctx.db.insert("users", { tokenIdentifier: "i|rec", role: "recruiter", createdAt: 1 });
    return { operatorId, candidateId, recruiterId };
  });
}

describe("auditLog", () => {
  it("chains each entry to the previous one starting from genesis", async () => {
    const t = make();
    const { operatorId } = await seed(t);
    await t.run(async (ctx) => {
      await appendAudit(ctx, { actorId: operatorId, action: "company.approve", targetKind: "company", targetId: "c1" });
      await appendAudit(ctx, { actorId: operatorId, action: "company.suspend", targetKind: "company", targetId: "c1" });
    });
    const rows = await t.run((ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect());
    expect(rows.map((r) => r.seq)).toEqual([1, 2]);
    expect(rows[0]!.prevHash).toBe(GENESIS_HASH);
    expect(rows[1]!.prevHash).toBe(rows[0]!.hash);
    expect(rows[0]!.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]!.hash).not.toBe(rows[1]!.hash);
    expect(await t.run((ctx) => verifyChain(ctx, "auditLog"))).toEqual({ ok: true, length: 2 });
  });

  it("an empty log verifies", async () => {
    expect(await make().run((ctx) => verifyChain(ctx, "auditLog"))).toEqual({ ok: true, length: 0 });
  });

  it("detects an edited entry", async () => {
    const t = make();
    const { operatorId } = await seed(t);
    await t.run(async (ctx) => {
      for (const action of ["a", "b", "c"]) await appendAudit(ctx, { actorId: operatorId, action, targetKind: "company", targetId: "c1" });
    });
    await t.run(async (ctx) => {
      const second = (await ctx.db.query("auditLog").withIndex("by_seq").collect())[1]!;
      await ctx.db.patch(second._id, { action: "tampered" });
    });
    expect(await t.run((ctx) => verifyChain(ctx, "auditLog"))).toEqual({ ok: false, brokenAtSeq: 2 });
  });

  it("stores the reason and detects it being edited", async () => {
    const t = make();
    const { operatorId } = await seed(t);
    await t.run((ctx) => appendAudit(ctx, { actorId: operatorId, action: "a", targetKind: "user", targetId: "u1", reason: "because" }));
    expect((await t.run((ctx) => ctx.db.query("auditLog").first()))?.reason).toBe("because");
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("auditLog").first())!;
      await ctx.db.patch(row._id, { reason: "different" });
    });
    expect(await t.run((ctx) => verifyChain(ctx, "auditLog"))).toEqual({ ok: false, brokenAtSeq: 1 });
  });

  it("detects a deleted entry", async () => {
    const t = make();
    const { operatorId } = await seed(t);
    await t.run(async (ctx) => {
      for (const action of ["a", "b", "c"]) await appendAudit(ctx, { actorId: operatorId, action, targetKind: "company", targetId: "c1" });
    });
    await t.run(async (ctx) => {
      const second = (await ctx.db.query("auditLog").withIndex("by_seq").collect())[1]!;
      await ctx.db.delete(second._id);
    });
    expect((await t.run((ctx) => verifyChain(ctx, "auditLog"))).ok).toBe(false);
  });

  it("detects removal of the newest entry only if a later checkpoint exists (documented limit: head truncation)", async () => {
    // Truncating the tail leaves a valid shorter chain; the length returned lets a periodic checkpoint catch it.
    const t = make();
    const { operatorId } = await seed(t);
    await t.run(async (ctx) => {
      for (const action of ["a", "b"]) await appendAudit(ctx, { actorId: operatorId, action, targetKind: "company", targetId: "c1" });
    });
    await t.run(async (ctx) => {
      const last = (await ctx.db.query("auditLog").withIndex("by_seq").order("desc").first())!;
      await ctx.db.delete(last._id);
    });
    expect(await t.run((ctx) => verifyChain(ctx, "auditLog"))).toEqual({ ok: true, length: 1 });
  });

  it("is written in the same transaction as the action: a failed action leaves no log row", async () => {
    const t = make();
    const { operatorId } = await seed(t);
    await expect(
      t.run(async (ctx) => {
        await appendAudit(ctx, { actorId: operatorId, action: "company.approve", targetKind: "company", targetId: "c1" });
        throw new Error("action failed after logging");
      }),
    ).rejects.toThrow("action failed");
    expect(await t.run((ctx) => ctx.db.query("auditLog").collect())).toEqual([]);
  });

  it("rejects oversized or control-character fields so a log line cannot be forged or bloated", async () => {
    const t = make();
    const { operatorId } = await seed(t);
    const outcome = (action: string) =>
      t.run((ctx) => appendAudit(ctx, { actorId: operatorId, action, targetKind: "company", targetId: "c1" })).then(
        () => "accepted",
        () => "rejected",
      );
    expect(await outcome("x".repeat(200))).toBe("rejected");
    expect(await outcome("a\nb")).toBe("rejected");
    expect(await outcome("fine-action")).toBe("accepted");
  });
});

describe("accessLog", () => {
  it("chains independently of the audit log and verifies", async () => {
    const t = make();
    const { candidateId, recruiterId } = await seed(t);
    await t.run(async (ctx) => {
      await appendAudit(ctx, { actorId: recruiterId, action: "x", targetKind: "t", targetId: "1" });
      await appendAccess(ctx, { candidateId, actorId: recruiterId, kind: "identity-read" });
      await appendAccess(ctx, { candidateId, actorId: recruiterId, kind: "document-access" });
    });
    const rows = await t.run((ctx) => ctx.db.query("accessLog").withIndex("by_seq").collect());
    expect(rows.map((r) => r.seq)).toEqual([1, 2]);
    expect(rows[0]!.prevHash).toBe(GENESIS_HASH);
    expect(await t.run((ctx) => verifyChain(ctx, "accessLog"))).toEqual({ ok: true, length: 2 });
  });

  it("detects a changed candidate on an entry", async () => {
    const t = make();
    const { candidateId, recruiterId, operatorId } = await seed(t);
    await t.run(async (ctx) => {
      await appendAccess(ctx, { candidateId, actorId: recruiterId, kind: "reveal" });
    });
    await t.run(async (ctx) => {
      const first = (await ctx.db.query("accessLog").withIndex("by_seq").first())!;
      await ctx.db.patch(first._id, { candidateId: operatorId });
    });
    expect(await t.run((ctx) => verifyChain(ctx, "accessLog"))).toEqual({ ok: false, brokenAtSeq: 1 });
  });

  it("detects a changed kind on an entry", async () => {
    const t = make();
    const { candidateId, recruiterId } = await seed(t);
    await t.run(async (ctx) => {
      await appendAccess(ctx, { candidateId, actorId: recruiterId, kind: "reveal" });
      await appendAccess(ctx, { candidateId, actorId: recruiterId, kind: "identity-read" });
    });
    await t.run(async (ctx) => {
      const first = (await ctx.db.query("accessLog").withIndex("by_seq").first())!;
      await ctx.db.patch(first._id, { kind: "evidence-read" });
    });
    expect(await t.run((ctx) => verifyChain(ctx, "accessLog"))).toEqual({ ok: false, brokenAtSeq: 1 });
  });
});
