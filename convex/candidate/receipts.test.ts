import { claimHash } from "@truthboard/core";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { buildWorld, who } from "../authz/world.test-helper";
import { inputsHashFor, viewHashFor } from "./hashes";
import { MAX_CLAIM_LENGTH } from "./receiptLimits";
import { CHECK_AGAIN_COOLDOWN_MS } from "./receipts";

type World = Awaited<ReturnType<typeof buildWorld>>;
const as = (w: World, name: string) => w.t.withIdentity(who(name));
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const rows = (w: World) => w.t.run((ctx) => ctx.db.query("receipts").collect());
const row = (w: World, id: Id<"receipts">) => w.t.run((ctx) => ctx.db.get(id));

/** A receipt the way ingestion (C2) will leave it: server-computed hashes, and optionally a trusted validation record. */
async function makeReceipt(
  w: World,
  owner: Id<"users">,
  over: { state?: "suggested" | "approved" | "rejected" | "withdrawn" | "invalidated"; claim?: string; validated?: boolean; sourceId?: Id<"sources"> } = {},
) {
  return w.t.run(async (ctx) => {
    const sourceId = over.sourceId ?? (await ctx.db.insert("sources", { candidateId: owner, kind: "link", status: "ingested", createdAt: 1 }));
    const claim = over.claim ?? "built a retrieval pipeline";
    const excerptId = await ctx.db.insert("excerpts", { candidateId: owner, sourceId, text: "excerpt text", location: "p1", snapshotHash: `snap-${Math.random()}`, dateCandidates: [], effectiveDate: null, createdAt: 1 });
    const excerptDoc = (await ctx.db.get(excerptId))!;
    const inputsHash = await inputsHashFor([excerptDoc]);
    const viewHash = await viewHashFor(claim, [excerptDoc]);
    const receiptId = await ctx.db.insert("receipts", {
      candidateId: owner, sourceId, excerptIds: [excerptId], version: 1, state: over.state ?? "suggested", claim, viewHash, inputsHash,
      validation: over.validated === false ? null : { receiptId: "pending", receiptVersion: 1, claimHash: claimHash(claim), inputsHash },
      createdAt: 1, updatedAt: 1,
    });
    if (over.validated !== false) await ctx.db.patch(receiptId, { validation: { receiptId, receiptVersion: 1, claimHash: claimHash(claim), inputsHash } });
    return { receiptId, sourceId, excerptId, viewHash, inputsHash };
  });
}

describe("every public candidate function is guarded", () => {
  it("refuses anonymous, recruiter, operator and role-less callers with forbidden, and changes nothing", async () => {
    const w = await buildWorld();
    const mine = await makeReceipt(w, w.ids.candidate);
    const before = JSON.stringify(await rows(w));
    const ref = api.candidate.receipts;
    for (const name of [null, "recruiter", "operator", "stranger"]) {
      const c = name ? as(w, name) : (w.t as unknown as ReturnType<typeof as>);
      const calls = {
        list: () => c.query(ref.list, {}),
        capacity: () => c.query(ref.checkApprovalCapacity, {}),
        preview: () => c.query(ref.preview, { receiptId: mine.receiptId }),
        approve: () => c.mutation(ref.approve, { receiptId: mine.receiptId, viewHash: mine.viewHash }),
        reject: () => c.mutation(ref.reject, { receiptId: mine.receiptId }),
        withdraw: () => c.mutation(ref.withdraw, { receiptId: mine.receiptId }),
        invalidate: () => c.mutation(ref.invalidate, { receiptId: mine.receiptId }),
        revise: () => c.mutation(ref.revise, { receiptId: mine.receiptId, claim: "x", excerptIds: [mine.excerptId] }),
        checkAgain: () => c.mutation(ref.checkAgain, { receiptId: mine.receiptId }),
        sources: () => c.query(api.candidate.sources.list, {}),
        workDate: () => c.query(api.candidate.sources.resolveWorkDate, { candidates: [], now: 0 }),
        excerpts: () => c.query(api.candidate.excerpts.list, {}),
      };
      for (const [label, call] of Object.entries(calls)) expect(await outcome(call()), `${name} ${label}`).toBe("forbidden");
    }
    expect(JSON.stringify(await rows(w))).toBe(before);
  });
});

describe("cross-candidate isolation", () => {
  it("another candidate can neither read nor change my receipts, even with my ids, and nothing changes", async () => {
    const w = await buildWorld();
    const mine = await makeReceipt(w, w.ids.candidate, { state: "approved" });
    const pending = await makeReceipt(w, w.ids.candidate);
    const before = JSON.stringify(await rows(w));
    const intruder = as(w, "candidate2");
    const ref = api.candidate.receipts;
    expect((await intruder.query(ref.list, {}))).toEqual([]);
    expect((await intruder.query(api.candidate.sources.list, {}))).toEqual([]);
    expect((await intruder.query(api.candidate.excerpts.list, {}))).toEqual([]);
    expect(await outcome(intruder.mutation(ref.approve, { receiptId: pending.receiptId, viewHash: pending.viewHash }))).toBe("not_found");
    expect(await outcome(intruder.mutation(ref.reject, { receiptId: pending.receiptId }))).toBe("not_found");
    expect(await outcome(intruder.mutation(ref.withdraw, { receiptId: mine.receiptId }))).toBe("not_found");
    expect(await outcome(intruder.mutation(ref.invalidate, { receiptId: mine.receiptId }))).toBe("not_found");
    expect(await outcome(intruder.mutation(ref.revise, { receiptId: pending.receiptId, claim: "stolen", excerptIds: [pending.excerptId] }))).toBe("not_found");
    expect(await outcome(intruder.mutation(ref.checkAgain, { receiptId: pending.receiptId }))).toBe("not_found");
    expect(JSON.stringify(await rows(w))).toBe(before);
  });

  it("a missing receipt id and another candidate's id give the same answer (no existence oracle)", async () => {
    const w = await buildWorld();
    const mine = await makeReceipt(w, w.ids.candidate);
    const gone = await w.t.run(async (ctx) => {
      const sourceId = await ctx.db.insert("sources", { candidateId: w.ids.candidate, kind: "link", status: "ingested", createdAt: 1 });
      const id = await ctx.db.insert("receipts", { candidateId: w.ids.candidate, sourceId, excerptIds: [], version: 1, state: "suggested", claim: "c", viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 });
      await ctx.db.delete(id);
      return id;
    });
    const intruder = as(w, "candidate2");
    expect(await outcome(intruder.mutation(api.candidate.receipts.reject, { receiptId: mine.receiptId }))).toBe(await outcome(intruder.mutation(api.candidate.receipts.reject, { receiptId: gone })));
  });

  it("revise refuses excerpts that belong to another candidate or to a different source, and changes nothing", async () => {
    const w = await buildWorld();
    const mine = await makeReceipt(w, w.ids.candidate);
    const theirs = await makeReceipt(w, w.ids.otherCandidate);
    const otherSourceMine = await makeReceipt(w, w.ids.candidate);
    // An excerpt owned by another candidate but filed under my receipt's own source isolates the ownership check.
    const foreignUnderMySource = await w.t.run((ctx) =>
      ctx.db.insert("excerpts", { candidateId: w.ids.otherCandidate, sourceId: mine.sourceId, text: "x", location: "p", snapshotHash: "foreign", dateCandidates: [], effectiveDate: null, createdAt: 1 }),
    );
    const before = JSON.stringify(await rows(w));
    const c = as(w, "candidate");
    for (const excerptId of [theirs.excerptId, otherSourceMine.excerptId, foreignUnderMySource]) {
      expect(await outcome(c.mutation(api.candidate.receipts.revise, { receiptId: mine.receiptId, claim: "new claim", excerptIds: [excerptId] }))).toBe("not_found");
    }
    expect(JSON.stringify(await rows(w))).toBe(before);
  });
});

describe("transitions", () => {
  it("approve moves a validated suggested receipt to approved when the confirmation matches the current view", async () => {
    const w = await buildWorld();
    const r = await makeReceipt(w, w.ids.candidate);
    await as(w, "candidate").mutation(api.candidate.receipts.approve, { receiptId: r.receiptId, viewHash: r.viewHash });
    expect((await row(w, r.receiptId))?.state).toBe("approved");
  });

  it("approve is refused for a wrong view hash, and without a trusted validation, leaving the receipt suggested", async () => {
    const w = await buildWorld();
    const wrong = await makeReceipt(w, w.ids.candidate);
    const unvalidated = await makeReceipt(w, w.ids.candidate, { validated: false });
    const c = as(w, "candidate");
    expect(await outcome(c.mutation(api.candidate.receipts.approve, { receiptId: wrong.receiptId, viewHash: "not-the-view-hash" }))).not.toBe("ok");
    expect(await outcome(c.mutation(api.candidate.receipts.approve, { receiptId: unvalidated.receiptId, viewHash: unvalidated.viewHash }))).not.toBe("ok");
    expect((await row(w, wrong.receiptId))?.state).toBe("suggested");
    expect((await row(w, unvalidated.receiptId))?.state).toBe("suggested");
  });

  it("reject, withdraw and invalidate move the receipt to the matching state", async () => {
    const w = await buildWorld();
    const c = as(w, "candidate");
    const rejected = await makeReceipt(w, w.ids.candidate);
    await c.mutation(api.candidate.receipts.reject, { receiptId: rejected.receiptId });
    expect((await row(w, rejected.receiptId))?.state).toBe("rejected");
    const withdrawn = await makeReceipt(w, w.ids.candidate, { state: "approved" });
    await c.mutation(api.candidate.receipts.withdraw, { receiptId: withdrawn.receiptId });
    expect((await row(w, withdrawn.receiptId))?.state).toBe("withdrawn");
    const invalidated = await makeReceipt(w, w.ids.candidate, { state: "approved" });
    await c.mutation(api.candidate.receipts.invalidate, { receiptId: invalidated.receiptId });
    expect((await row(w, invalidated.receiptId))?.state).toBe("invalidated");
  });

  it("illegal transitions are refused and leave the row unchanged", async () => {
    const w = await buildWorld();
    const c = as(w, "candidate");
    const suggested = await makeReceipt(w, w.ids.candidate);
    const approved = await makeReceipt(w, w.ids.candidate, { state: "approved" });
    const rejectedAlready = await makeReceipt(w, w.ids.candidate, { state: "rejected" });
    expect(await outcome(c.mutation(api.candidate.receipts.withdraw, { receiptId: suggested.receiptId }))).not.toBe("ok");
    expect(await outcome(c.mutation(api.candidate.receipts.reject, { receiptId: approved.receiptId }))).not.toBe("ok");
    expect(await outcome(c.mutation(api.candidate.receipts.approve, { receiptId: rejectedAlready.receiptId, viewHash: rejectedAlready.viewHash }))).not.toBe("ok");
    expect((await row(w, suggested.receiptId))?.state).toBe("suggested");
    expect((await row(w, approved.receiptId))?.state).toBe("approved");
    expect((await row(w, rejectedAlready.receiptId))?.state).toBe("rejected");
  });

  it("works while the candidate is hidden, blocked by a company, ineligible and every company is suspended", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((x) => x.userId === w.ids.candidate)!;
      await ctx.db.patch(s._id, { visible: false });
      await ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.company });
      await ctx.db.patch(w.ids.company, { status: "suspended" });
      const e = (await ctx.db.query("eligibilityDecisions").collect()).find((x) => x.candidateId === w.ids.candidate)!;
      await ctx.db.patch(e._id, { outcome: "deny" });
    });
    const r = await makeReceipt(w, w.ids.candidate);
    const c = as(w, "candidate");
    expect((await c.query(api.candidate.receipts.list, {})).length).toBe(1);
    await c.mutation(api.candidate.receipts.approve, { receiptId: r.receiptId, viewHash: r.viewHash });
    await c.mutation(api.candidate.receipts.withdraw, { receiptId: r.receiptId });
    expect((await row(w, r.receiptId))?.state).toBe("withdrawn");
  });
});

describe("revise", () => {
  it("creates a new version, clears approval, validation and assessment, and recomputes both hashes on the server", async () => {
    const w = await buildWorld();
    const r = await makeReceipt(w, w.ids.candidate, { state: "approved" });
    await w.t.run((ctx) => ctx.db.patch(r.receiptId, { assessment: { score: 3 } }));
    await as(w, "candidate").mutation(api.candidate.receipts.revise, { receiptId: r.receiptId, claim: "a different claim", excerptIds: [r.excerptId] });
    const after = (await row(w, r.receiptId))!;
    expect(after).toMatchObject({ version: 2, state: "suggested", validation: null, claim: "a different claim" });
    expect(after.assessment).toBeUndefined();
    const excerpt = (await w.t.run((ctx) => ctx.db.get(r.excerptId)))!;
    expect(after.viewHash).toBe(await viewHashFor("a different claim", [excerpt]));
    expect(after.viewHash).not.toBe(r.viewHash);
    expect(after.inputsHash).toBe(await inputsHashFor([excerpt]));
  });

  it("does not let the browser choose the hashes: extra hash arguments are rejected", async () => {
    const w = await buildWorld();
    const r = await makeReceipt(w, w.ids.candidate);
    const call = (as(w, "candidate") as any).mutation(api.candidate.receipts.revise, { receiptId: r.receiptId, claim: "c", excerptIds: [r.excerptId], viewHash: "forged", inputsHash: "forged" });
    expect(await outcome(call)).not.toBe("ok");
    expect((await row(w, r.receiptId))?.version).toBe(1);
  });

  it("a revised receipt cannot be approved with the old view hash", async () => {
    const w = await buildWorld();
    const r = await makeReceipt(w, w.ids.candidate);
    const c = as(w, "candidate");
    await c.mutation(api.candidate.receipts.revise, { receiptId: r.receiptId, claim: "edited", excerptIds: [r.excerptId] });
    expect(await outcome(c.mutation(api.candidate.receipts.approve, { receiptId: r.receiptId, viewHash: r.viewHash }))).not.toBe("ok");
  });
});

describe("the twelve-receipt cap", () => {
  async function twelveApproved(w: World) {
    const ids: Id<"receipts">[] = [];
    for (let i = 0; i < 12; i += 1) ids.push((await makeReceipt(w, w.ids.candidate, { state: "approved", claim: `claim ${i}` })).receiptId);
    return ids;
  }

  it("refuses the 13th approval with cap_reached and leaves it suggested", async () => {
    const w = await buildWorld();
    await twelveApproved(w);
    const thirteenth = await makeReceipt(w, w.ids.candidate);
    expect(await outcome(as(w, "candidate").mutation(api.candidate.receipts.approve, { receiptId: thirteenth.receiptId, viewHash: thirteenth.viewHash }))).toBe("cap_reached");
    expect((await row(w, thirteenth.receiptId))?.state).toBe("suggested");
    expect(await as(w, "candidate").query(api.candidate.receipts.checkApprovalCapacity, {})).toMatchObject({ ok: false, reason: "cap_reached" });
  });

  it("allows the 12th approval", async () => {
    const w = await buildWorld();
    for (let i = 0; i < 11; i += 1) await makeReceipt(w, w.ids.candidate, { state: "approved", claim: `claim ${i}` });
    const twelfth = await makeReceipt(w, w.ids.candidate);
    expect(await outcome(as(w, "candidate").mutation(api.candidate.receipts.approve, { receiptId: twelfth.receiptId, viewHash: twelfth.viewHash }))).toBe("ok");
    expect((await row(w, twelfth.receiptId))?.state).toBe("approved");
  });

  it("withdrawn, invalidated, rejected and suggested receipts do not count toward the cap", async () => {
    const w = await buildWorld();
    for (let i = 0; i < 11; i += 1) await makeReceipt(w, w.ids.candidate, { state: "approved", claim: `claim ${i}` });
    for (const state of ["withdrawn", "invalidated", "rejected", "suggested"] as const) await makeReceipt(w, w.ids.candidate, { state, claim: state });
    const twelfth = await makeReceipt(w, w.ids.candidate);
    expect(await as(w, "candidate").query(api.candidate.receipts.checkApprovalCapacity, {})).toMatchObject({ ok: true });
    expect(await outcome(as(w, "candidate").mutation(api.candidate.receipts.approve, { receiptId: twelfth.receiptId, viewHash: twelfth.viewHash }))).toBe("ok");
    expect((await row(w, twelfth.receiptId))?.state).toBe("approved");
  });

  it("withdrawing one approved receipt frees a slot for another approval", async () => {
    const w = await buildWorld();
    const approved = await twelveApproved(w);
    const waiting = await makeReceipt(w, w.ids.candidate);
    const c = as(w, "candidate");
    await c.mutation(api.candidate.receipts.withdraw, { receiptId: approved[0]! });
    expect(await outcome(c.mutation(api.candidate.receipts.approve, { receiptId: waiting.receiptId, viewHash: waiting.viewHash }))).toBe("ok");
    expect((await row(w, waiting.receiptId))?.state).toBe("approved");
  });

  it("another candidate's approved receipts do not count against mine", async () => {
    const w = await buildWorld();
    for (let i = 0; i < 12; i += 1) await makeReceipt(w, w.ids.otherCandidate, { state: "approved", claim: `theirs ${i}` });
    const mine = await makeReceipt(w, w.ids.candidate);
    expect(await as(w, "candidate").query(api.candidate.receipts.checkApprovalCapacity, {})).toMatchObject({ ok: true });
    expect(await outcome(as(w, "candidate").mutation(api.candidate.receipts.approve, { receiptId: mine.receiptId, viewHash: mine.viewHash }))).toBe("ok");
    expect((await row(w, mine.receiptId))?.state).toBe("approved");
  });
});

describe("preview and capacity counts", () => {
  it("shows exactly the claim and excerpts the stored hash binds, and nothing identifying", async () => {
    const w = await buildWorld();
    const mine = await makeReceipt(w, w.ids.candidate, { claim: "shipped it" });
    const view = await as(w, "candidate").query(api.candidate.receipts.preview, { receiptId: mine.receiptId });
    expect(view).toMatchObject({ claim: "shipped it", viewHash: mine.viewHash, current: true, validated: true, state: "suggested", version: 1 });
    expect(view.excerpts).toEqual([{ id: mine.excerptId, location: "p1", text: "excerpt text" }]);
    expect(Object.keys(view).sort()).toEqual(["claim", "current", "excerpts", "receiptId", "state", "validated", "version", "viewHash"]);
  });
  it("reports validated only for a validation bound to this exact version, claim and inputs", async () => {
    const w = await buildWorld();
    const c = as(w, "candidate");
    const preview = (id: Id<"receipts">) => c.query(api.candidate.receipts.preview, { receiptId: id });
    const unvalidated = await makeReceipt(w, w.ids.candidate, { validated: false });
    expect((await preview(unvalidated.receiptId)).validated).toBe(false);
    // A revision clears the validation, so the new version is not approvable until the check runs again.
    const revised = await makeReceipt(w, w.ids.candidate);
    await c.mutation(api.candidate.receipts.revise, { receiptId: revised.receiptId, claim: "edited", excerptIds: [revised.excerptId] });
    expect((await preview(revised.receiptId)).validated).toBe(false);
    // A record left over from another version, claim, input set or receipt does not count.
    for (const stale of [{ receiptVersion: 2 }, { claimHash: claimHash("other") }, { inputsHash: "other" }, { receiptId: unvalidated.receiptId }]) {
      const r = await makeReceipt(w, w.ids.candidate);
      await w.t.run(async (ctx) => {
        const doc = (await ctx.db.get(r.receiptId))!;
        await ctx.db.patch(r.receiptId, { validation: { ...doc.validation!, ...stale } });
      });
      expect((await preview(r.receiptId)).validated, JSON.stringify(stale)).toBe(false);
    }
  });
  it("reports a stored hash that no longer matches the content as not current", async () => {
    const w = await buildWorld();
    const mine = await makeReceipt(w, w.ids.candidate);
    await w.t.run((ctx) => ctx.db.patch(mine.excerptId, { text: "changed underneath" }));
    expect((await as(w, "candidate").query(api.candidate.receipts.preview, { receiptId: mine.receiptId })).current).toBe(false);
  });
  it("never shows another candidate's excerpt even if a receipt points at it", async () => {
    const w = await buildWorld();
    const mine = await makeReceipt(w, w.ids.candidate);
    const theirs = await makeReceipt(w, w.ids.otherCandidate);
    await w.t.run((ctx) => ctx.db.patch(mine.receiptId, { excerptIds: [theirs.excerptId] }));
    const view = await as(w, "candidate").query(api.candidate.receipts.preview, { receiptId: mine.receiptId });
    expect(view.excerpts).toEqual([]);
    expect(view.current).toBe(false);
  });
  it("hides another candidate's receipt as not_found", async () => {
    const w = await buildWorld();
    const theirs = await makeReceipt(w, w.ids.otherCandidate);
    expect(await outcome(as(w, "candidate").query(api.candidate.receipts.preview, { receiptId: theirs.receiptId }))).toBe("not_found");
  });
  it("counts approved receipts against the limit of 12", async () => {
    const w = await buildWorld();
    expect(await as(w, "candidate").query(api.candidate.receipts.checkApprovalCapacity, {})).toMatchObject({ ok: true, approvedCount: 0, limit: 12 });
    for (let i = 0; i < 3; i++) await makeReceipt(w, w.ids.candidate, { state: "approved" });
    await makeReceipt(w, w.ids.candidate, { state: "withdrawn" });
    await makeReceipt(w, w.ids.otherCandidate, { state: "approved" });
    expect(await as(w, "candidate").query(api.candidate.receipts.checkApprovalCapacity, {})).toMatchObject({ ok: true, approvedCount: 3, limit: 12 });
  });
});

describe("revise keeps a real, checkable receipt", () => {
  /** Extra excerpts on the receipt's own source. */
  const moreExcerpts = (w: World, owner: Id<"users">, sourceId: Id<"sources">, n: number) => w.t.run(async (ctx) => {
    const ids: Id<"excerpts">[] = [];
    for (let i = 0; i < n; i++) ids.push(await ctx.db.insert("excerpts", { candidateId: owner, sourceId, text: `more ${i}`, location: `m${i}`, snapshotHash: `m${i}`, dateCandidates: [], effectiveDate: null, createdAt: 1 }));
    return ids;
  });

  it("refuses no excerpts, too many, or repeated ones, and a blank or over-long claim, changing nothing", async () => {
    const w = await buildWorld();
    const r = await makeReceipt(w, w.ids.candidate);
    const extra = await moreExcerpts(w, w.ids.candidate, r.sourceId, 5);
    const before = JSON.stringify(await rows(w));
    const revise = (claim: string, excerptIds: Id<"excerpts">[]) => outcome(as(w, "candidate").mutation(api.candidate.receipts.revise, { receiptId: r.receiptId, claim, excerptIds }));
    expect(await revise("a claim with no evidence", [])).toBe("invalid_excerpts");
    expect(await revise("too many", [r.excerptId, ...extra])).toBe("invalid_excerpts");
    expect(await revise("repeated", [r.excerptId, r.excerptId])).toBe("invalid_excerpts");
    expect(await revise("   \n\t ", [r.excerptId])).toBe("invalid_claim");
    expect(await revise("\u200b", [r.excerptId])).toBe("invalid_claim");
    expect(await revise("\u200b".repeat(MAX_CLAIM_LENGTH), [r.excerptId])).toBe("invalid_claim");
    expect(await revise(" \u200b \u2060\ufeff\u00ad\u034f\ufe0f ", [r.excerptId])).toBe("invalid_claim");
    expect(await revise("x".repeat(501), [r.excerptId])).toBe("invalid_claim");
    expect(await revise("🚀".repeat(501), [r.excerptId])).toBe("invalid_claim");
    expect(JSON.stringify(await rows(w))).toBe(before);
  });

  it("accepts the limits exactly, counting the claim in code points, and stores the trimmed claim", async () => {
    const w = await buildWorld();
    const r = await makeReceipt(w, w.ids.candidate);
    const extra = await moreExcerpts(w, w.ids.candidate, r.sourceId, 4);
    const c = as(w, "candidate");
    expect(await outcome(c.mutation(api.candidate.receipts.revise, { receiptId: r.receiptId, claim: `  ${"🚀".repeat(500)}  `, excerptIds: [r.excerptId, ...extra] }))).toBe("ok");
    expect(await row(w, r.receiptId)).toMatchObject({ claim: "🚀".repeat(500), version: 2, excerptIds: [r.excerptId, ...extra] });
    // Invisible characters around visible text do not make a claim blank.
    expect(await outcome(c.mutation(api.candidate.receipts.revise, { receiptId: r.receiptId, claim: "\u200bShipped a fix", excerptIds: [r.excerptId] }))).toBe("ok");
    expect(await row(w, r.receiptId)).toMatchObject({ claim: "\u200bShipped a fix", version: 3 });
  });

  it("approval refuses a receipt that cites no excerpts, even with a validation forged to match", async () => {
    const w = await buildWorld();
    const r = await makeReceipt(w, w.ids.candidate);
    const empty = await w.t.run(async (ctx) => {
      const doc = (await ctx.db.get(r.receiptId))!;
      const viewHash = await viewHashFor(doc.claim, []);
      const inputsHash = await inputsHashFor([]);
      await ctx.db.patch(r.receiptId, { excerptIds: [], viewHash, inputsHash, validation: { receiptId: r.receiptId, receiptVersion: 1, claimHash: claimHash(doc.claim), inputsHash } });
      return { viewHash };
    });
    expect(await outcome(as(w, "candidate").mutation(api.candidate.receipts.approve, { receiptId: r.receiptId, viewHash: empty.viewHash }))).toMatch(/cites no excerpts/);
    expect((await row(w, r.receiptId))?.state).toBe("suggested");
  });
});

describe("checkAgain", () => {
  const minuteAgo = () => Date.now() - CHECK_AGAIN_COOLDOWN_MS - 1;
  const setCheck = (w: World, id: Id<"receipts">, check: { status: "checking" | "unavailable" | "unsupported" | "masking_refused"; at: number; version?: number }) =>
    w.t.run((ctx) => ctx.db.patch(id, { check: { version: 1, ...check } }));
  const checkAgain = (w: World, id: Id<"receipts">) => outcome(as(w, "candidate").mutation(api.candidate.receipts.checkAgain, { receiptId: id }));
  const scheduledChecks = (w: World) => w.t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).filter((job) => job.name.includes("validateReceipt")).length);

  it("re-runs the check after unavailable or masking_refused once the cooldown has passed, and marks it checking", async () => {
    for (const status of ["unavailable", "masking_refused"] as const) {
      const w = await buildWorld();
      const r = await makeReceipt(w, w.ids.candidate, { validated: false });
      await setCheck(w, r.receiptId, { status, at: minuteAgo() });
      expect(await checkAgain(w, r.receiptId), status).toBe("ok");
      expect((await row(w, r.receiptId))?.check).toMatchObject({ version: 1, status: "checking" });
      expect(await scheduledChecks(w)).toBe(1);
      expect(await checkAgain(w, r.receiptId), `${status} again at once`).toBe("check_too_soon");
      expect(await scheduledChecks(w)).toBe(1);
    }
  });

  it("refuses within the cooldown, after unsupported, and for validated, approved or other-version outcomes", async () => {
    const w = await buildWorld();
    const recent = await makeReceipt(w, w.ids.candidate, { validated: false });
    await setCheck(w, recent.receiptId, { status: "unavailable", at: Date.now() });
    expect(await checkAgain(w, recent.receiptId)).toBe("check_too_soon");
    const unsupported = await makeReceipt(w, w.ids.candidate, { validated: false });
    await setCheck(w, unsupported.receiptId, { status: "unsupported", at: minuteAgo() });
    expect(await checkAgain(w, unsupported.receiptId)).toBe("invalid_state");
    const validated = await makeReceipt(w, w.ids.candidate);
    expect(await checkAgain(w, validated.receiptId)).toBe("invalid_state");
    const approved = await makeReceipt(w, w.ids.candidate, { state: "approved", validated: false });
    expect(await checkAgain(w, approved.receiptId)).toBe("invalid_state");
    const empty = await makeReceipt(w, w.ids.candidate, { validated: false });
    await w.t.run((ctx) => ctx.db.patch(empty.receiptId, { excerptIds: [], updatedAt: minuteAgo() }));
    expect(await checkAgain(w, empty.receiptId)).toBe("invalid_state");
    // An unsupported result recorded for an older version does not block checking the current one.
    const older = await makeReceipt(w, w.ids.candidate, { validated: false });
    await w.t.run((ctx) => ctx.db.patch(older.receiptId, { version: 2, check: { version: 1, status: "unsupported", at: minuteAgo() }, updatedAt: minuteAgo() }));
    expect(await checkAgain(w, older.receiptId)).toBe("ok");
    expect(await scheduledChecks(w)).toBe(1);
  });

  it("restarts a check that never reported, but only after the cooldown", async () => {
    const w = await buildWorld();
    const r = await makeReceipt(w, w.ids.candidate, { validated: false });
    await w.t.run((ctx) => ctx.db.patch(r.receiptId, { updatedAt: Date.now() }));
    expect(await checkAgain(w, r.receiptId)).toBe("check_too_soon");
    await w.t.run((ctx) => ctx.db.patch(r.receiptId, { updatedAt: minuteAgo() }));
    expect(await checkAgain(w, r.receiptId)).toBe("ok");
  });
});
