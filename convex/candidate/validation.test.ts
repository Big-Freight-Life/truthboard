import { claimHash } from "@truthboard/core";
import { describe, expect, it } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { buildWorld } from "../authz/world.test-helper";
import { MAX_CLAIM_LENGTH, MAX_OPEN_SUGGESTIONS_PER_SOURCE } from "./validation";

type World = Awaited<ReturnType<typeof buildWorld>>;
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));

async function seed(w: World, owner: Id<"users">, count = 2, status: "ingested" | "pending" = "ingested") {
  return w.t.run(async (ctx) => {
    const sourceId = await ctx.db.insert("sources", { candidateId: owner, kind: "link", status, createdAt: 1 });
    const excerptIds: Id<"excerpts">[] = [];
    for (let i = 0; i < count; i++) excerptIds.push(await ctx.db.insert("excerpts", { candidateId: owner, sourceId, text: `text ${i}`, location: `p${i}`, snapshotHash: `s${i}`, dateCandidates: [], effectiveDate: null, createdAt: 1 }));
    return { sourceId, excerptIds };
  });
}
const receipts = (w: World) => w.t.run((ctx) => ctx.db.query("receipts").collect());

describe("insertProposals", () => {
  it("creates suggested, unvalidated receipts with server-computed hashes and dedupes repeats", async () => {
    const w = await buildWorld();
    const { sourceId, excerptIds } = await seed(w, w.ids.candidate);
    const args = { candidateId: w.ids.candidate, sourceId, proposals: [{ claim: "  built a thing  ", excerptIds: [excerptIds[0]!, excerptIds[0]!] }] };
    expect(await w.t.mutation(internal.candidate.validation.insertProposals, args)).toEqual({ created: 1, skipped: 0 });
    expect(await w.t.mutation(internal.candidate.validation.insertProposals, args)).toEqual({ created: 0, skipped: 1 });
    const [r] = await receipts(w);
    expect(r).toMatchObject({ state: "suggested", version: 1, claim: "built a thing", validation: null, excerptIds: [excerptIds[0]] });
    expect(r!.viewHash).toMatch(/^[0-9a-f]{64}$/);
    expect(r!.inputsHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("skips proposals that cite foreign, missing, too many or no excerpts, or have an empty or oversized claim", async () => {
    const w = await buildWorld();
    const mine = await seed(w, w.ids.candidate, 6);
    const other = await seed(w, w.ids.recruiter);
    const otherSource = await seed(w, w.ids.candidate, 1);
    const gone = await w.t.run(async (ctx) => { const id = await ctx.db.insert("excerpts", { candidateId: w.ids.candidate, sourceId: mine.sourceId, text: "x", location: "z", snapshotHash: "z", dateCandidates: [], effectiveDate: null, createdAt: 1 }); await ctx.db.delete(id); return id; });
    const proposals = [
      { claim: "ok claim", excerptIds: [other.excerptIds[0]!] },
      { claim: "ok claim", excerptIds: [otherSource.excerptIds[0]!] },
      { claim: "ok claim", excerptIds: [gone] },
      { claim: "ok claim", excerptIds: mine.excerptIds },
      { claim: "ok claim", excerptIds: [] },
      { claim: "   ", excerptIds: [mine.excerptIds[0]!] },
      { claim: "\u200b", excerptIds: [mine.excerptIds[0]!] },
      { claim: " \u200b\u2060\ufeff\u00ad ", excerptIds: [mine.excerptIds[0]!] },
      { claim: "x".repeat(MAX_CLAIM_LENGTH + 1), excerptIds: [mine.excerptIds[0]!] },
      { claim: "🚀".repeat(MAX_CLAIM_LENGTH + 1), excerptIds: [mine.excerptIds[0]!] },
    ];
    expect(await w.t.mutation(internal.candidate.validation.insertProposals, { candidateId: w.ids.candidate, sourceId: mine.sourceId, proposals })).toEqual({ created: 0, skipped: proposals.length });
    expect(await receipts(w)).toHaveLength(0);
  });

  it("measures a proposed claim in code points, like a candidate edit, so a claim at the limit in emoji is kept", async () => {
    const w = await buildWorld();
    const { sourceId, excerptIds } = await seed(w, w.ids.candidate);
    const claim = "🚀".repeat(MAX_CLAIM_LENGTH);
    expect(claim.length).toBe(2 * MAX_CLAIM_LENGTH);
    expect(await w.t.mutation(internal.candidate.validation.insertProposals, { candidateId: w.ids.candidate, sourceId, proposals: [{ claim, excerptIds: [excerptIds[0]!] }] })).toEqual({ created: 1, skipped: 0 });
    expect((await receipts(w))[0]).toMatchObject({ claim });
  });

  it("refuses another candidate's source and a source that is not ingested", async () => {
    const w = await buildWorld();
    const s = await seed(w, w.ids.candidate);
    const pending = await seed(w, w.ids.candidate, 1, "pending");
    expect(await outcome(w.t.mutation(internal.candidate.validation.insertProposals, { candidateId: w.ids.recruiter, sourceId: s.sourceId, proposals: [] }))).toBe("not_found");
    expect(await outcome(w.t.mutation(internal.candidate.validation.insertProposals, { candidateId: w.ids.candidate, sourceId: pending.sourceId, proposals: [] }))).toBe("not_found");
  });

  it("stops at the open-suggestion cap per source", async () => {
    const w = await buildWorld();
    const { sourceId, excerptIds } = await seed(w, w.ids.candidate, 1);
    const proposals = Array.from({ length: MAX_OPEN_SUGGESTIONS_PER_SOURCE + 3 }, (_, i) => ({ claim: `claim ${i}`, excerptIds: [excerptIds[0]!] }));
    expect(await w.t.mutation(internal.candidate.validation.insertProposals, { candidateId: w.ids.candidate, sourceId, proposals })).toEqual({ created: MAX_OPEN_SUGGESTIONS_PER_SOURCE, skipped: 3 });
  });
});

describe("open-suggestion cap counts only suggested receipts", () => {
  it("existing suggestions use up the cap while approved ones do not", async () => {
    const w = await buildWorld();
    const { sourceId, excerptIds } = await seed(w, w.ids.candidate, 1);
    await w.t.run(async (ctx) => {
      for (let i = 0; i < MAX_OPEN_SUGGESTIONS_PER_SOURCE; i++) {
        await ctx.db.insert("receipts", { candidateId: w.ids.candidate, sourceId, excerptIds, version: 1, state: i < 5 ? "approved" : "suggested", claim: `old ${i}`, viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 });
      }
    });
    // 15 suggested exist, so only 5 more fit; approved receipts do not count against the cap.
    const proposals = Array.from({ length: 8 }, (_, i) => ({ claim: `new ${i}`, excerptIds }));
    expect(await w.t.mutation(internal.candidate.validation.insertProposals, { candidateId: w.ids.candidate, sourceId, proposals })).toEqual({ created: 5, skipped: 3 });
  });
});

describe("recordValidation", () => {
  async function proposed(w: World) {
    const { sourceId, excerptIds } = await seed(w, w.ids.candidate, 1);
    await w.t.mutation(internal.candidate.validation.insertProposals, { candidateId: w.ids.candidate, sourceId, proposals: [{ claim: "built a thing", excerptIds }] });
    const [r] = await receipts(w);
    return { r: r!, excerptIds };
  }

  it("writes the validation record only when version, claim hash and inputs hash all match", async () => {
    const w = await buildWorld();
    const { r } = await proposed(w);
    const good = { receiptId: r._id, version: 1, claimHash: claimHash("built a thing"), inputsHash: r.inputsHash };
    for (const bad of [{ version: 2 }, { claimHash: claimHash("another claim") }, { inputsHash: "0".repeat(64) }]) {
      expect(await outcome(w.t.mutation(internal.candidate.validation.recordValidation, { ...good, ...bad }))).toBe("stale_validation");
    }
    expect((await receipts(w))[0]!.validation).toBeNull();
    await w.t.mutation(internal.candidate.validation.recordValidation, good);
    expect((await receipts(w))[0]!.validation).toEqual({ receiptId: r._id, receiptVersion: 1, claimHash: claimHash("built a thing"), inputsHash: r.inputsHash });
  });

  it("refuses when the excerpts changed or vanished after the check ran, and for non-suggested receipts", async () => {
    const w = await buildWorld();
    const { r, excerptIds } = await proposed(w);
    const good = { receiptId: r._id, version: 1, claimHash: claimHash("built a thing"), inputsHash: r.inputsHash };
    await w.t.run((ctx) => ctx.db.patch(excerptIds[0]!, { location: "moved" }));
    expect(await outcome(w.t.mutation(internal.candidate.validation.recordValidation, good))).toBe("stale_validation");
    await w.t.run((ctx) => ctx.db.delete(excerptIds[0]!));
    expect(await outcome(w.t.mutation(internal.candidate.validation.recordValidation, good))).toBe("stale_validation");
    await w.t.run((ctx) => ctx.db.patch(r._id, { state: "rejected" }));
    expect(await outcome(w.t.mutation(internal.candidate.validation.recordValidation, good))).toBe("not_found");
  });

  it("refuses to validate or expose a receipt whose excerpt belongs to a different source", async () => {
    const w = await buildWorld();
    const { r, excerptIds } = await proposed(w);
    const elsewhere = await seed(w, w.ids.candidate, 1);
    await w.t.run((ctx) => ctx.db.patch(excerptIds[0]!, { sourceId: elsewhere.sourceId }));
    expect(await w.t.query(internal.candidate.validation.getForValidation, { receiptId: r._id })).toBeNull();
    expect(await outcome(w.t.mutation(internal.candidate.validation.recordValidation, { receiptId: r._id, version: 1, claimHash: claimHash("built a thing"), inputsHash: r.inputsHash }))).toBe("stale_validation");
  });

  it("getForValidation returns the check input only for a suggested receipt with all its excerpts", async () => {
    const w = await buildWorld();
    const { r, excerptIds } = await proposed(w);
    const got = await w.t.query(internal.candidate.validation.getForValidation, { receiptId: r._id });
    expect(got).toMatchObject({ version: 1, claim: "built a thing", claimHash: claimHash("built a thing"), inputsHash: r.inputsHash, excerpts: [{ id: excerptIds[0], text: "text 0" }] });
    await w.t.run((ctx) => ctx.db.patch(r._id, { state: "approved" }));
    expect(await w.t.query(internal.candidate.validation.getForValidation, { receiptId: r._id })).toBeNull();
    await w.t.run((ctx) => ctx.db.patch(r._id, { state: "suggested" }));
    await w.t.run((ctx) => ctx.db.delete(excerptIds[0]!));
    expect(await w.t.query(internal.candidate.validation.getForValidation, { receiptId: r._id })).toBeNull();
  });
});
