import { CONSENT_VERSION, DEFAULT_NOTIFICATION_PREFS, MAX_OPEN_REQUESTS } from "@truthboard/core";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { appendAccess } from "../authz/logs";
import { buildWorld, who } from "../authz/world.test-helper";

type World = Awaited<ReturnType<typeof buildWorld>>;
const as = (w: World, name: string) => w.t.withIdentity(who(name));
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const ALL_ON = { age: true, score: true, reveal: true, human: true };

/**
 * Fill every table that holds candidate data for one candidate, with strings unique to them, through the public
 * functions where they exist and directly otherwise (as ingestion and employer actions would). Returns every row id.
 */
async function fill(w: World, name: string, candidateId: Id<"users">, tag: string, companyId: Id<"companies">, actorId: Id<"users">) {
  const me = as(w, name);
  await me.mutation(api.candidate.account.saveProfile, { name: `Name ${tag}`, linkedinUrl: `https://www.linkedin.com/in/${tag}`, bio: `Bio ${tag}` });
  await me.mutation(api.candidate.account.saveConsent, { version: CONSENT_VERSION, points: ALL_ON });
  await me.mutation(api.candidate.account.attestRights, { confirmed: true });
  await me.mutation(api.candidate.blocks.blockName, { name: `Blocked ${tag}` });
  await me.mutation(api.candidate.notifications.save, { prefs: { ...DEFAULT_NOTIFICATION_PREFS, policy: { app: false, email: true } } });
  const rows = await w.t.run(async (ctx: MutationCtx) => {
    const sourceId = await ctx.db.insert("sources", { candidateId, kind: "link", status: "ingested", url: `https://example.test/${tag}`, createdAt: 1 });
    const excerptId = await ctx.db.insert("excerpts", { candidateId, sourceId, text: `Excerpt ${tag}`, location: "p1", snapshotHash: `snap-${tag}`, dateCandidates: [], effectiveDate: null, createdAt: 1 });
    const receiptId = await ctx.db.insert("receipts", { candidateId, sourceId, excerptIds: [excerptId], version: 1, state: "suggested", claim: `Claim ${tag}`, viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 });
    await ctx.db.insert("uploadTickets", { candidateId, createdAt: 11, expiresAt: 12 });
    await appendAccess(ctx, { candidateId, actorId, companyId, kind: "reveal" });
    return { sourceId, excerptId, receiptId };
  });
  const request = await me.mutation(api.candidate.requests.create, { type: "correct", receiptId: rows.receiptId, detail: `Please correct ${tag} details` });
  return { ...rows, requestId: request.id };
}

describe("data export", () => {
  it("contains all of the candidate's data and none of anyone else's", async () => {
    const w = await buildWorld();
    const a = await fill(w, "candidate", w.ids.candidate, "alpha", w.ids.company, w.ids.recruiter);
    const b = await fill(w, "candidate2", w.ids.otherCandidate, "bravo", w.ids.otherCompany, w.ids.outsider);
    const exported = await as(w, "candidate").query(api.candidate.exportData.exportData, {});
    const text = JSON.stringify(exported);

    expect(exported.format).toBe("truthboard-export-1");
    expect(exported.account).toMatchObject({ userId: w.ids.candidate, role: "candidate" });
    expect(exported.identities).toEqual([expect.objectContaining({ provider: "stand-in", subject: "candidate" })]);
    expect(exported.profile).toMatchObject({ name: "Name alpha", linkedinUrl: "https://www.linkedin.com/in/alpha", bio: "Bio alpha" });
    expect(exported.settings).toMatchObject({ consent: expect.objectContaining({ version: CONSENT_VERSION, points: ALL_ON }), rightsAttestedAt: expect.any(Number) });
    expect(exported.consentHistory.map((h) => h.kind)).toEqual(["consent", "rights"]);
    expect(exported.blocks.names).toEqual([expect.objectContaining({ name: "Blocked alpha" })]);
    expect(exported.accessLog).toEqual([expect.objectContaining({ kind: "reveal", companyName: "Acme" })]);
    expect(exported.eligibility).toEqual([expect.objectContaining({ jobId: w.ids.job, company: "Acme", outcome: "allow" })]);
    expect(exported.sources.map((s) => s.id)).toEqual([a.sourceId]);
    expect(exported.excerpts.map((e) => [e.id, e.text])).toEqual([[a.excerptId, "Excerpt alpha"]]);
    expect(exported.receipts.map((r) => [r.id, r.claim])).toEqual([[a.receiptId, "Claim alpha"]]);
    expect(exported.uploads).toEqual([{ createdAt: 11, expiresAt: 12, consumedAt: null }]);
    expect((exported.requests ?? []).map((r) => [r.id, r.type, r.receiptId])).toEqual([[a.requestId, "correct", a.receiptId]]);
    expect(exported.notifications?.policy).toEqual({ app: false, email: true });

    // Nothing of the other candidate, of who accessed, or of companies that never touched this candidate.
    for (const foreign of [w.ids.otherCandidate, b.sourceId, b.excerptId, b.receiptId, b.requestId, "bravo", "Other", w.ids.otherCompany, w.ids.recruiter, w.ids.outsider]) {
      expect(text, String(foreign)).not.toContain(foreign);
    }
  });

  it("works while the candidate is hidden and blocks every company (self-access stays open)", async () => {
    const w = await buildWorld();
    await as(w, "candidate").mutation(api.candidate.account.saveConsent, { version: CONSENT_VERSION, points: { ...ALL_ON, score: false } });
    await as(w, "candidate").mutation(api.candidate.blocks.blockName, { name: "Acme" });
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status: "suspended" }));
    expect((await as(w, "candidate").query(api.candidate.exportData.exportData, {})).account?.userId).toBe(w.ids.candidate);
  });
});

describe("notification settings", () => {
  it("starts from the defaults and keeps each candidate's own choices", async () => {
    const w = await buildWorld();
    expect(await as(w, "candidate").query(api.candidate.notifications.get, {})).toEqual(DEFAULT_NOTIFICATION_PREFS);
    const changed = { ...DEFAULT_NOTIFICATION_PREFS, updates: { app: true, email: false } };
    await as(w, "candidate").mutation(api.candidate.notifications.save, { prefs: changed });
    await as(w, "candidate").mutation(api.candidate.notifications.save, { prefs: changed });
    // Saving again updates the one row.
    expect(await w.t.run((ctx) => ctx.db.query("notificationPrefs").collect())).toHaveLength(1);
    expect(await as(w, "candidate").query(api.candidate.notifications.get, {})).toEqual(changed);
    expect(await as(w, "candidate2").query(api.candidate.notifications.get, {})).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });
});

describe("requests for human review or correction", () => {
  it("records an open request with trimmed detail, listed newest first to its owner only", async () => {
    const w = await buildWorld();
    await as(w, "candidate").mutation(api.candidate.requests.create, { type: "review", detail: "  Please have a person look at this.  " });
    await as(w, "candidate").mutation(api.candidate.requests.create, { type: "correct", detail: "The date on my receipt is wrong." });
    const mine = await as(w, "candidate").query(api.candidate.requests.list, {});
    expect(mine.map((r) => [r.type, r.detail, r.status])).toEqual([
      ["correct", "The date on my receipt is wrong.", "open"],
      ["review", "Please have a person look at this.", "open"],
    ]);
    expect(await as(w, "candidate2").query(api.candidate.requests.list, {})).toEqual([]);
  });

  it("refuses too little detail and another candidate's receipt, and stores nothing", async () => {
    const w = await buildWorld();
    const theirs = await w.t.run(async (ctx) => {
      const sourceId = await ctx.db.insert("sources", { candidateId: w.ids.otherCandidate, kind: "link", status: "ingested", createdAt: 1 });
      return ctx.db.insert("receipts", { candidateId: w.ids.otherCandidate, sourceId, excerptIds: [], version: 1, state: "suggested", claim: "c", viewHash: "v", inputsHash: "i", validation: null, createdAt: 1, updatedAt: 1 });
    });
    const me = as(w, "candidate");
    expect(await outcome(me.mutation(api.candidate.requests.create, { type: "review", detail: "too short" }))).toBe("detail_too_short");
    expect(await outcome(me.mutation(api.candidate.requests.create, { type: "review", detail: "x".repeat(2001) }))).toBe("detail_too_long");
    expect(await outcome(me.mutation(api.candidate.requests.create, { type: "correct", receiptId: theirs, detail: "This receipt is not right." }))).toBe("not_found");
    expect(await w.t.run((ctx) => ctx.db.query("candidateRequests").collect())).toEqual([]);
  });
});

describe("open request cap", () => {
  it("refuses a new request once the candidate has the maximum open, with an opaque error, per candidate", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      for (let i = 0; i < MAX_OPEN_REQUESTS; i++) await ctx.db.insert("candidateRequests", { candidateId: w.ids.candidate, type: "review", detail: `Request number ${i}`, status: "open", createdAt: i });
    });
    expect(await outcome(as(w, "candidate").mutation(api.candidate.requests.create, { type: "review", detail: "One more request, please." }))).toBe("request_limit");
    expect((await w.t.run((ctx) => ctx.db.query("candidateRequests").collect())).length).toBe(MAX_OPEN_REQUESTS);
    expect(await outcome(as(w, "candidate2").mutation(api.candidate.requests.create, { type: "review", detail: "My first request here." }))).toBe("ok");
  });
});

describe("every C4 candidate function is guarded", () => {
  it("refuses anonymous, recruiter, operator and role-less callers with forbidden, and changes nothing", async () => {
    const w = await buildWorld();
    const snapshot = () => w.t.run(async (ctx) => JSON.stringify(await Promise.all(
      (["candidateSettings", "candidateProfiles", "consentHistory", "blocks", "nameBlocks", "notificationPrefs", "candidateRequests"] as const).map((t) => ctx.db.query(t).collect()),
    )));
    const before = await snapshot();
    for (const name of [null, "recruiter", "operator", "stranger"]) {
      const c = name ? as(w, name) : (w.t as unknown as ReturnType<typeof as>);
      const calls = {
        status: () => c.query(api.candidate.account.status, {}),
        saveProfile: () => c.mutation(api.candidate.account.saveProfile, { name: "X", linkedinUrl: "https://www.linkedin.com/in/x", bio: "" }),
        saveConsent: () => c.mutation(api.candidate.account.saveConsent, { version: CONSENT_VERSION, points: ALL_ON }),
        attestRights: () => c.mutation(api.candidate.account.attestRights, { confirmed: true }),
        consentHistory: () => c.query(api.candidate.account.consentHistory, {}),
        blocks: () => c.query(api.candidate.blocks.list, {}),
        blockCompany: () => c.mutation(api.candidate.blocks.blockCompany, { companyId: w.ids.company }),
        unblockCompany: () => c.mutation(api.candidate.blocks.unblockCompany, { companyId: w.ids.company }),
        blockName: () => c.mutation(api.candidate.blocks.blockName, { name: "Acme" }),
        unblockName: () => c.mutation(api.candidate.blocks.unblockName, { nameKey: "acme" }),
        accessLog: () => c.query(api.candidate.activity.accessLog, {}),
        notifications: () => c.query(api.candidate.notifications.get, {}),
        saveNotifications: () => c.mutation(api.candidate.notifications.save, { prefs: DEFAULT_NOTIFICATION_PREFS }),
        requests: () => c.query(api.candidate.requests.list, {}),
        createRequest: () => c.mutation(api.candidate.requests.create, { type: "review", detail: "Please review this decision." }),
        exportData: () => c.query(api.candidate.exportData.exportData, {}),
      };
      for (const [label, call] of Object.entries(calls)) expect(await outcome(call()), `${name} ${label}`).toBe("forbidden");
    }
    expect(await snapshot()).toBe(before);
  });
});
