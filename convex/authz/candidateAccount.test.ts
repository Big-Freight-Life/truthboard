import { CONSENT_VERSION, DEFAULT_NOTIFICATION_PREFS, MAX_NAME_BLOCKS, companyNameKey } from "@truthboard/core";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  blockCompany,
  blockName,
  createOwnRequest,
  unblockCompany,
  unblockName,
  writeConsent,
  writeProfile,
  writeRightsAttestation,
} from "./candidateAccount";
import { Refusal } from "./guards";
import { authorize } from "./index";
import { readOwnNotificationPrefs, writeOwnNotificationPrefs } from "./notificationPrefs";
import { buildWorld, who, recordSession } from "./world.test-helper";
import { jobRowFields, starterDraft } from "./employerJobs";

/**
 * C4 rules enforced by authz: employers see a candidate only while the current consent is accepted with every point on
 * and publication rights are attested; blocks by company and by typed name end employer access; and the candidate's
 * own access log, account and export are self-access, open whatever their visibility.
 */
type World = Awaited<ReturnType<typeof buildWorld>>;
const as = (w: World, name: string) => w.t.withIdentity(who(name));
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const ALL_ON = { age: true, score: true, reveal: true, human: true };
const masked = (w: World, name = "recruiter", jobId: Id<"jobs"> = w.ids.job) =>
  as(w, name).run((ctx) => authorize(ctx, { op: "employer.maskedCandidate", jobId, candidateId: w.ids.candidate }));
const identity = (w: World) => as(w, "recruiter").run((ctx) => authorize(ctx, { op: "employer.identity", jobId: w.ids.job, candidateId: w.ids.candidate }));
const settingsOf = (w: World, userId: Id<"users">) =>
  w.t.run(async (ctx) => (await ctx.db.query("candidateSettings").collect()).find((row) => row.userId === userId)!);
const patchSettings = (w: World, patch: Record<string, unknown>) =>
  w.t.run(async (ctx) => {
    const row = (await ctx.db.query("candidateSettings").collect()).find((s) => s.userId === w.ids.candidate)!;
    await ctx.db.patch(row._id, patch);
  });
/** A second company with a recruiter, a published job and an allowing eligibility decision, named as given. */
async function addCompany(w: World, name: string, recruiterName: string) {
  return w.t.run(async (ctx) => {
    const recruiter = await ctx.db.insert("users", { role: "recruiter", createdAt: 1 });
    await ctx.db.insert("identities", { provider: "stand-in", subject: recruiterName, tokenIdentifier: `x|${recruiterName}`, userId: recruiter, createdAt: 1 });
    await recordSession(ctx, recruiterName, recruiter);
    const company = await ctx.db.insert("companies", { name, nameKey: companyNameKey(name), website: "https://n.example", domainVerified: true, status: "approved", revealQuota: 5 });
    await ctx.db.insert("memberships", { companyId: company, userId: recruiter, role: "recruiter", status: "active" });
    const job = await ctx.db.insert("jobs", { companyId: company, status: "published", ...jobRowFields(starterDraft("Test job"), 1) });
    await ctx.db.insert("eligibilityDecisions", { candidateId: w.ids.candidate, jobId: job, outcome: "allow", version: "t" });
    return { recruiter, company, job };
  });
}

describe("hidden until consent is in force (candidate gate)", () => {
  it("allows a candidate with the current consent, every point on and rights attested (the test world)", async () => {
    const w = await buildWorld();
    expect((await masked(w)).allowed).toBe(true);
  });

  it("hides a candidate whose accepted consent is an older version, from masked and identity reads alike", async () => {
    const w = await buildWorld();
    await patchSettings(w, { consent: { version: "0.9", acceptedAt: 1, points: ALL_ON } });
    expect(await masked(w)).toEqual({ allowed: false, reason: "consent_not_in_force" });
    await w.t.run((ctx) => ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate, status: "active", createdAt: 1 }));
    expect(await identity(w)).toEqual({ allowed: false, reason: "consent_not_in_force" });
  });

  it("hides a candidate with any consent point off, with no consent, or without the rights attestation", async () => {
    for (const point of ["age", "score", "reveal", "human"] as const) {
      const w = await buildWorld();
      await patchSettings(w, { consent: { version: CONSENT_VERSION, acceptedAt: 1, points: { ...ALL_ON, [point]: false } } });
      expect(await masked(w), point).toEqual({ allowed: false, reason: "consent_not_in_force" });
    }
    const none = await buildWorld();
    await patchSettings(none, { consent: undefined });
    expect(await masked(none)).toEqual({ allowed: false, reason: "consent_not_in_force" });
    const noRights = await buildWorld();
    await patchSettings(noRights, { rightsAttestedAt: undefined });
    expect(await masked(noRights)).toEqual({ allowed: false, reason: "consent_not_in_force" });
  });

  it("shows the candidate again once they accept the current version, and self-access stays open while hidden", async () => {
    const w = await buildWorld();
    await patchSettings(w, { consent: { version: "0.9", acceptedAt: 1, points: ALL_ON } });
    // Self-access while hidden: status, access log and export all work.
    expect((await as(w, "candidate").query(api.candidate.account.status, {})).visibleToEmployers).toBe(false);
    expect(await outcome(as(w, "candidate").query(api.candidate.activity.accessLog, {}))).toBe("ok");
    expect(await outcome(as(w, "candidate").query(api.candidate.exportData.exportData, {}))).toBe("ok");
    await as(w, "candidate").mutation(api.candidate.account.saveConsent, { version: CONSENT_VERSION, points: ALL_ON });
    expect((await masked(w)).allowed).toBe(true);
    expect((await as(w, "candidate").query(api.candidate.account.status, {})).visibleToEmployers).toBe(true);
  });

  it("refuses consent for a version other than the current one and records nothing", async () => {
    const w = await buildWorld();
    const before = await settingsOf(w, w.ids.candidate);
    expect(await outcome(as(w, "candidate").mutation(api.candidate.account.saveConsent, { version: "0.9", points: ALL_ON }))).toBe("consent_version_changed");
    expect(await settingsOf(w, w.ids.candidate)).toEqual(before);
    expect(await w.t.run((ctx) => ctx.db.query("consentHistory").collect())).toEqual([]);
  });

  it("hides the candidate when they turn a point off in settings, and records each change in their history", async () => {
    const w = await buildWorld();
    expect(await as(w, "candidate").mutation(api.candidate.account.saveConsent, { version: CONSENT_VERSION, points: { ...ALL_ON, reveal: false } })).toEqual({ consentInForce: false });
    expect(await masked(w)).toEqual({ allowed: false, reason: "consent_not_in_force" });
    expect(await as(w, "candidate").mutation(api.candidate.account.saveConsent, { version: CONSENT_VERSION, points: ALL_ON })).toEqual({ consentInForce: true });
    expect((await masked(w)).allowed).toBe(true);
    const history = await w.t.run((ctx) => ctx.db.query("consentHistory").collect());
    expect(history.map((h) => [h.candidateId, h.kind, h.points?.reveal])).toEqual([
      [w.ids.candidate, "consent", false],
      [w.ids.candidate, "consent", true],
    ]);
  });
});

describe("onboarding writes", () => {
  it("a new candidate is hidden until profile, consent and rights are done, in that order", async () => {
    const w = await buildWorld();
    // A candidate who signed up but has not onboarded: no settings row at all.
    const settingsId = (await settingsOf(w, w.ids.candidate))._id;
    await w.t.run((ctx) => ctx.db.delete(settingsId));
    const me = as(w, "candidate");
    expect(await me.query(api.candidate.account.status, {})).toMatchObject({ onboarded: false, visibleToEmployers: false, profile: null, consent: null, consentVersion: CONSENT_VERSION });
    // Rights cannot be attested before the profile and an in-force consent.
    expect(await outcome(me.mutation(api.candidate.account.attestRights, { confirmed: true }))).toBe("onboarding_incomplete");
    await me.mutation(api.candidate.account.saveProfile, { name: " Ada ", linkedinUrl: "https://www.linkedin.com/in/ada", bio: "Builds things." });
    expect(await outcome(me.mutation(api.candidate.account.attestRights, { confirmed: true }))).toBe("onboarding_incomplete");
    await me.mutation(api.candidate.account.saveConsent, { version: CONSENT_VERSION, points: ALL_ON });
    expect(await masked(w)).toEqual({ allowed: false, reason: "consent_not_in_force" });
    await me.mutation(api.candidate.account.attestRights, { confirmed: true });
    expect(await me.query(api.candidate.account.status, {})).toMatchObject({ onboarded: true, visibleToEmployers: true, profile: { name: "Ada", linkedinUrl: "https://www.linkedin.com/in/ada", bio: "Builds things." } });
    expect((await masked(w)).allowed).toBe(true);
  });

  it("needs the profile for the rights step even after consent, and never counts a candidate without one as onboarded", async () => {
    const w = await buildWorld();
    // The test world candidate has consent and rights but no profile (as before C4): not onboarded.
    expect(await as(w, "candidate").query(api.candidate.account.status, {})).toMatchObject({ onboarded: false, visibleToEmployers: true });
    const fresh = await buildWorld();
    const settingsId = (await settingsOf(fresh, fresh.ids.candidate))._id;
    await fresh.t.run((ctx) => ctx.db.delete(settingsId));
    const me = as(fresh, "candidate");
    await me.mutation(api.candidate.account.saveConsent, { version: CONSENT_VERSION, points: ALL_ON });
    expect(await outcome(me.mutation(api.candidate.account.attestRights, { confirmed: true }))).toBe("onboarding_incomplete");
  });

  it("refuses an invalid profile with the core reason and stores nothing", async () => {
    const w = await buildWorld();
    const me = as(w, "candidate");
    expect(await outcome(me.mutation(api.candidate.account.saveProfile, { name: "​", linkedinUrl: "https://www.linkedin.com/in/ada", bio: "" }))).toBe("invalid_name");
    expect(await outcome(me.mutation(api.candidate.account.saveProfile, { name: "Ada", linkedinUrl: "https://example.com/ada", bio: "" }))).toBe("invalid_linkedin");
    expect(await outcome(me.mutation(api.candidate.account.saveProfile, { name: "Ada", linkedinUrl: "https://www.linkedin.com/in/ada", bio: "x".repeat(281) }))).toBe("invalid_bio");
    expect(await w.t.run((ctx) => ctx.db.query("candidateProfiles").collect())).toEqual([]);
  });

  it("never lets one candidate change another's settings: writes go to the signed-in candidate only", async () => {
    const w = await buildWorld();
    const other = await settingsOf(w, w.ids.otherCandidate);
    await as(w, "candidate").mutation(api.candidate.account.saveConsent, { version: CONSENT_VERSION, points: { ...ALL_ON, age: false } });
    expect(await settingsOf(w, w.ids.otherCandidate)).toEqual(other);
  });
});

describe("blocking a company", () => {
  /** An access-log entry for the candidate from the company, as a reveal leaves one. */
  const logAccess = (w: World, companyId: Id<"companies">, actorId: Id<"users">, jobId?: Id<"jobs">) =>
    w.t.run(async (ctx) => {
      const { appendAccess } = await import("./logs");
      await appendAccess(ctx, { candidateId: w.ids.candidate, actorId, companyId, ...(jobId ? { jobId } : {}), kind: "reveal" });
    });

  it("blocks a company from the candidate's access log, ends its access and revokes its reveal grants for good", async () => {
    const w = await buildWorld();
    await logAccess(w, w.ids.company, w.ids.recruiter, w.ids.job);
    const grantId = await w.t.run((ctx) => ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate, status: "active", createdAt: 1 }));
    const me = as(w, "candidate");
    await me.mutation(api.candidate.blocks.blockCompany, { companyId: w.ids.company });
    expect(await masked(w)).toEqual({ allowed: false, reason: "candidate_blocks_company" });
    expect((await w.t.run((ctx) => ctx.db.get(grantId)))!.status).toBe("revoked");
    expect((await me.query(api.candidate.blocks.list, {})).companies).toEqual([expect.objectContaining({ companyId: w.ids.company, name: "Acme" })]);
    await me.mutation(api.candidate.blocks.unblockCompany, { companyId: w.ids.company });
    expect((await masked(w)).allowed).toBe(true);
    // Unblocking does not restore the grant.
    expect((await w.t.run((ctx) => ctx.db.get(grantId)))!.status).toBe("revoked");
  });

  it("refuses to block a company that is not in the candidate's access log, without saying whether it exists", async () => {
    const w = await buildWorld();
    const me = as(w, "candidate");
    expect(await outcome(me.mutation(api.candidate.blocks.blockCompany, { companyId: w.ids.company }))).toBe("not_found");
    expect(await outcome(me.mutation(api.candidate.blocks.blockCompany, { companyId: "not-an-id" }))).toBe("not_found");
    expect(await outcome(me.mutation(api.candidate.blocks.blockCompany, { companyId: w.ids.job }))).toBe("not_found");
    expect(await w.t.run((ctx) => ctx.db.query("blocks").collect())).toEqual([]);
  });
});

describe("blocking a company by typed name", () => {
  it("gives the identical result whether or not a company with that name exists", async () => {
    const w = await buildWorld();
    const existing = await as(w, "candidate").mutation(api.candidate.blocks.blockName, { name: "Acme" });
    const unknown = await as(w, "candidate2").mutation(api.candidate.blocks.blockName, { name: "Nobody Holdings" });
    expect(existing).toEqual(unknown);
    expect(existing).toEqual({ status: "blocked" });
    // The same work is scheduled either way: the mutation never looks companies up.
    const jobs = await w.t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).map((job) => job.name));
    expect(jobs).toHaveLength(2);
    expect(new Set(jobs).size).toBe(1);
  });

  it("gives the identical errors whether or not the name exists (empty, too long, already blocked)", async () => {
    const w = await buildWorld();
    const me = as(w, "candidate");
    const them = as(w, "candidate2");
    expect(await outcome(me.mutation(api.candidate.blocks.blockName, { name: "​ " }))).toBe("invalid_company_name");
    expect(await outcome(me.mutation(api.candidate.blocks.blockName, { name: "A".repeat(101) }))).toBe("invalid_company_name");
    await me.mutation(api.candidate.blocks.blockName, { name: "Acme" });
    await them.mutation(api.candidate.blocks.blockName, { name: "Nobody Holdings" });
    expect(await me.mutation(api.candidate.blocks.blockName, { name: " ACME " })).toEqual({ status: "already_blocked" });
    expect(await them.mutation(api.candidate.blocks.blockName, { name: "nobody  holdings" })).toEqual({ status: "already_blocked" });
  });

  it("matches the company case-insensitively after NFKC and trimming, and denies it every read", async () => {
    const w = await buildWorld();
    await as(w, "candidate").mutation(api.candidate.blocks.blockName, { name: "  ＡＣＭＥ " });
    expect(await masked(w)).toEqual({ allowed: false, reason: "candidate_blocks_company" });
    expect(await masked(w, "outsider", w.ids.otherJob)).not.toEqual({ allowed: false, reason: "candidate_blocks_company" });
  });

  it("covers a company created after the block, and lists the block as blocked by name", async () => {
    const w = await buildWorld();
    await as(w, "candidate").mutation(api.candidate.blocks.blockName, { name: "Later Labs" });
    const later = await addCompany(w, "later labs", "laterRecruiter");
    expect(await masked(w, "laterRecruiter", later.job)).toEqual({ allowed: false, reason: "candidate_blocks_company" });
    const list = await as(w, "candidate").query(api.candidate.blocks.list, {});
    expect(list.names).toEqual([expect.objectContaining({ name: "Later Labs", nameKey: "later labs" })]);
    // The list never reveals whether a company has that name.
    expect(JSON.stringify(list)).not.toContain(later.company);
  });

  it("revokes active reveal grants of a matching company in the scheduled step, and unblocking does not restore them", async () => {
    const w = await buildWorld();
    const grantId = await w.t.run((ctx) => ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate, status: "active", createdAt: 1 }));
    const otherGrant = await w.t.run((ctx) => ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.otherCandidate, status: "active", createdAt: 1 }));
    const otherCompanyGrant = await w.t.run((ctx) => ctx.db.insert("revealGrants", { recruiterId: w.ids.outsider, companyId: w.ids.otherCompany, jobId: w.ids.otherJob, candidateId: w.ids.candidate, status: "active", createdAt: 1 }));
    await as(w, "candidate").mutation(api.candidate.blocks.blockName, { name: "acme" });
    await w.t.finishAllScheduledFunctions(() => {});
    expect((await w.t.run((ctx) => ctx.db.get(grantId)))!.status).toBe("revoked");
    expect((await w.t.run((ctx) => ctx.db.get(otherGrant)))!.status).toBe("active");
    expect((await w.t.run((ctx) => ctx.db.get(otherCompanyGrant)))!.status).toBe("active");
    await as(w, "candidate").mutation(api.candidate.blocks.unblockName, { nameKey: "acme" });
    expect((await masked(w)).allowed).toBe(true);
    expect((await w.t.run((ctx) => ctx.db.get(grantId)))!.status).toBe("revoked");
  });
});

describe("the candidate's access log", () => {
  it("lists only the candidate's own entries, with company name and kind, and never the person who accessed", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const { appendAccess } = await import("./logs");
      await appendAccess(ctx, { candidateId: w.ids.candidate, actorId: w.ids.recruiter, companyId: w.ids.company, jobId: w.ids.job, kind: "reveal" });
      await appendAccess(ctx, { candidateId: w.ids.otherCandidate, actorId: w.ids.outsider, companyId: w.ids.otherCompany, kind: "evidence-read" });
    });
    const log = await as(w, "candidate").query(api.candidate.activity.accessLog, {});
    expect(log).toEqual([expect.objectContaining({ kind: "reveal", companyId: w.ids.company, companyName: "Acme", blocked: false })]);
    expect(JSON.stringify(log)).not.toContain(w.ids.recruiter);
    expect(JSON.stringify(log)).not.toContain("Other");
  });
});

describe("review fixes: caps, no global sequence numbers, name blocks shown as blocked", () => {
  it("caps name blocks per candidate with the same opaque error whether or not a company has the name, and schedules nothing", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      for (let i = 0; i < MAX_NAME_BLOCKS; i++) await ctx.db.insert("nameBlocks", { candidateId: w.ids.candidate, name: `Co ${i}`, nameKey: `co ${i}`, createdAt: 1 });
    });
    const me = as(w, "candidate");
    expect(await outcome(me.mutation(api.candidate.blocks.blockName, { name: "Acme" }))).toBe("name_block_limit");
    expect(await outcome(me.mutation(api.candidate.blocks.blockName, { name: "Nobody Holdings" }))).toBe("name_block_limit");
    // An existing block is still recognised at the cap; nothing new is stored or scheduled.
    expect(await me.mutation(api.candidate.blocks.blockName, { name: "co 1" })).toEqual({ status: "already_blocked" });
    expect(await w.t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).length)).toBe(0);
    expect((await w.t.run((ctx) => ctx.db.query("nameBlocks").collect())).length).toBe(MAX_NAME_BLOCKS);
    // The cap is per candidate.
    expect(await as(w, "candidate2").mutation(api.candidate.blocks.blockName, { name: "Acme" })).toEqual({ status: "blocked" });
  });

  it("revokes grants only through the company name-key index", async () => {
    const w = await buildWorld();
    // A company whose stored key differs from its name's key is not found by the index (the key is the index's contract).
    const grantId = await w.t.run(async (ctx) => {
      await ctx.db.patch(w.ids.company, { nameKey: "something else" });
      return ctx.db.insert("revealGrants", { recruiterId: w.ids.recruiter, companyId: w.ids.company, jobId: w.ids.job, candidateId: w.ids.candidate, status: "active", createdAt: 1 });
    });
    await as(w, "candidate").mutation(api.candidate.blocks.blockName, { name: "Acme" });
    await w.t.finishAllScheduledFunctions(() => {});
    expect((await w.t.run((ctx) => ctx.db.get(grantId)))!.status).toBe("active");
    // The gate still matches the live company name, so the block holds regardless.
    expect(await masked(w)).toEqual({ allowed: false, reason: "candidate_blocks_company" });
  });

  it("never returns the global access-log sequence number, in the access log or the export", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const { appendAccess } = await import("./logs");
      for (let i = 0; i < 3; i++) await appendAccess(ctx, { candidateId: w.ids.otherCandidate, actorId: w.ids.outsider, companyId: w.ids.otherCompany, kind: "evidence-read" });
      await appendAccess(ctx, { candidateId: w.ids.candidate, actorId: w.ids.recruiter, companyId: w.ids.company, kind: "reveal" });
    });
    const log = await as(w, "candidate").query(api.candidate.activity.accessLog, {});
    expect(log).toHaveLength(1);
    expect(Object.keys(log[0]!)).not.toContain("seq");
    expect(typeof log[0]!.id).toBe("string");
    const exported = await as(w, "candidate").query(api.candidate.exportData.exportData, {});
    expect(JSON.stringify(exported)).not.toMatch(/"seq"/);
    expect(exported.accessLog.map((e: { id: string }) => e.id)).toEqual([log[0]!.id]);
  });

  it("shows a company the candidate blocked by name as blocked by name in their access log", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const { appendAccess } = await import("./logs");
      await appendAccess(ctx, { candidateId: w.ids.candidate, actorId: w.ids.recruiter, companyId: w.ids.company, kind: "reveal" });
    });
    const me = as(w, "candidate");
    expect((await me.query(api.candidate.activity.accessLog, {}))[0]).toMatchObject({ blocked: false, blockedBy: null });
    await me.mutation(api.candidate.blocks.blockName, { name: " ACME " });
    expect((await me.query(api.candidate.activity.accessLog, {}))[0]).toMatchObject({ blocked: true, blockedBy: "name", blockedNameKey: "acme" });
    await me.mutation(api.candidate.blocks.unblockName, { nameKey: "acme" });
    await me.mutation(api.candidate.blocks.blockCompany, { companyId: w.ids.company });
    expect((await me.query(api.candidate.activity.accessLog, {}))[0]).toMatchObject({ blocked: true, blockedBy: "company" });
  });
});

describe("Z2 guards: every C4 writer checks its capability", () => {
  // A real candidate.self capability from authorize, then the same with another operation or no actor.
  const capabilities = (w: World) =>
    as(w, "candidate").run(async (ctx) => {
      const decision = await authorize(ctx, { op: "candidate.self" });
      if (!decision.allowed) throw new Error("expected allowed");
      return decision.capability;
    });
  const refusal = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => (e instanceof Refusal ? e.rule : String(e)));

  it("refuses a capability for another operation, or with no actor, before writing anything", async () => {
    const w = await buildWorld();
    const real = await capabilities(w);
    const wrongOp = { ...real, op: "self.account" } as unknown as typeof real;
    const noActor = { ...real, actor: null } as unknown as typeof real;
    const profile = { name: "Sam", linkedinUrl: "https://www.linkedin.com/in/sam", bio: "" };
    const writers: Record<string, (ctx: MutationCtx, c: typeof real) => Promise<unknown>> = {
      writeProfile: (ctx, c) => writeProfile(ctx, c, profile),
      writeConsent: (ctx, c) => writeConsent(ctx, c, { version: CONSENT_VERSION, points: ALL_ON }),
      writeRightsAttestation: (ctx, c) => writeRightsAttestation(ctx, c),
      blockCompany: (ctx, c) => blockCompany(ctx, c, w.ids.company),
      unblockCompany: (ctx, c) => unblockCompany(ctx, c, w.ids.company),
      blockName: (ctx, c) => blockName(ctx, c, "Acme"),
      unblockName: (ctx, c) => unblockName(ctx, c, "acme"),
      createOwnRequest: (ctx, c) => createOwnRequest(ctx, c, { type: "review", detail: "Please have a person look." }),
    };
    const snapshot = () => w.t.run(async (ctx) => JSON.stringify(await Promise.all(
      (["candidateSettings", "candidateProfiles", "consentHistory", "blocks", "nameBlocks", "candidateRequests"] as const).map((t) => ctx.db.query(t).collect()),
    )));
    const before = await snapshot();
    for (const [name, write] of Object.entries(writers)) {
      expect(await refusal(w.t.run((ctx) => write(ctx, wrongOp))), `${name} wrong op`).toBe("wrong_operation");
      expect(await refusal(w.t.run((ctx) => write(ctx, noActor))), `${name} no actor`).toBe("no_actor");
    }
    expect(await snapshot()).toBe(before);
  });
});

describe("Z2: notification choices go through self.notifications, keyed by the session's user", () => {
  const selfNotifications = (w: World, name: string) =>
    as(w, name).run(async (ctx) => {
      const decision = await authorize(ctx, { op: "self.notifications" });
      if (!decision.allowed) throw new Error("expected allowed");
      return decision.capability;
    });

  it("reads and writes only the capability's own user's row", async () => {
    const w = await buildWorld();
    const mine = await selfNotifications(w, "candidate");
    const changed = { ...DEFAULT_NOTIFICATION_PREFS, updates: { app: true, email: false } };
    await w.t.run((ctx) => writeOwnNotificationPrefs(ctx, mine, changed));
    const rows = await w.t.run((ctx) => ctx.db.query("notificationPrefs").collect());
    expect(rows.map((r) => r.userId)).toEqual([w.ids.candidate]);
    expect(await w.t.run((ctx) => readOwnNotificationPrefs(ctx, mine))).toEqual(changed);
    const theirs = await selfNotifications(w, "candidate2");
    expect(await w.t.run((ctx) => readOwnNotificationPrefs(ctx, theirs))).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });

  it("refuses another operation's capability, one with no actor, or one whose user is not its actor", async () => {
    const w = await buildWorld();
    const real = await selfNotifications(w, "candidate");
    const refusal = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => (e instanceof Refusal ? e.rule : String(e)));
    const write = (c: typeof real) => refusal(w.t.run((ctx) => writeOwnNotificationPrefs(ctx, c, DEFAULT_NOTIFICATION_PREFS)));
    expect(await write({ ...real, op: "self.account" } as unknown as typeof real)).toBe("wrong_operation");
    expect(await write({ ...real, actor: null } as unknown as typeof real)).toBe("no_actor");
    expect(await write({ ...real, userId: w.ids.otherCandidate } as unknown as typeof real)).toBe("not_own_user");
    expect(await refusal(w.t.run((ctx) => readOwnNotificationPrefs(ctx, { ...real, userId: w.ids.otherCandidate } as unknown as typeof real)))).toBe("not_own_user");
    expect(await w.t.run((ctx) => ctx.db.query("notificationPrefs").collect())).toEqual([]);
  });
});
