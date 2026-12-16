import { describe, expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import { authorize } from "./index";
import { verifyChain } from "./logs";
import { buildWorld, insertUser, ISSUER, who } from "./world.test-helper";

describe("operator grant", () => {
  it("is not reachable from any client: the public api type excludes it and a public call is refused", async () => {
    const w = await buildWorld();
    // @ts-expect-error operators is internal-only, so it is absent from the public api type
    const publicRef = api.authz.operators.grant;
    const outcome = await w.t.withIdentity(who("operator")).mutation(publicRef, { provider: "stand-in", subject: "x", reason: "y" }).then(() => "ran", () => "refused");
    expect(outcome).toBe("refused");
  });

  it("makes a user an operator and records who, what and why in the audit log in the same transaction", async () => {
    const w = await buildWorld();
    const target = await w.t.run((ctx) => insertUser(ctx, "newop", "recruiter", 1));
    await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "newop", reason: "  ops lead onboarding  " });
    const user = await w.t.run((ctx) => ctx.db.get(target));
    expect(user?.role).toBe("operator");
    const log = await w.t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ actorId: "system", action: "operator.grant", targetKind: "user", targetId: target, reason: "ops lead onboarding" });
    expect(await w.t.run((ctx) => verifyChain(ctx, "auditLog"))).toEqual({ ok: true, length: 1 });
  });

  it("then lets that user use operator operations, and the session reports an operator session type", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => insertUser(ctx, "newop", "recruiter", 1));
    await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "newop", reason: "onboarding" });
    expect(await w.t.withIdentity(who("newop")).query(api.identity.session.current, {})).toEqual({ state: "ready", role: "operator", sessionType: "operator-web" });
  });

  it("refuses an unknown user, and writes no audit entry", async () => {
    const w = await buildWorld();
    const outcome = await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "nobody", reason: "x" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(outcome).toContain("user_not_found");
    expect(await w.t.run((ctx) => ctx.db.query("auditLog").collect())).toEqual([]);
  });

  it("refuses someone who already is an operator", async () => {
    const w = await buildWorld();
    const outcome = await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "operator", reason: "x" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(outcome).toContain("already_operator");
  });

  it("refuses a candidate with candidate data, so operators never hold candidate data", async () => {
    const w = await buildWorld();
    const outcome = await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "candidate", reason: "x" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(outcome).toContain("has_candidate_data");
    expect((await w.t.run((ctx) => ctx.db.get(w.ids.candidate)))?.role).toBe("candidate");
  });

  it("refuses a non-candidate account that still holds candidate data", async () => {
    const w = await buildWorld();
    const id = await w.t.run(async (ctx) => {
      const user = await insertUser(ctx, "mixed", "recruiter", 1);
      await ctx.db.insert("candidateSettings", { userId: user, visible: true, deleted: false });
      return user;
    });
    const outcome = await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "mixed", reason: "x" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(outcome).toContain("has_candidate_data");
    expect((await w.t.run((ctx) => ctx.db.get(id)))?.role).toBe("recruiter");
  });

  it("refuses an active company member", async () => {
    const w = await buildWorld();
    const outcome = await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "recruiter", reason: "x" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(outcome).toContain("has_company_membership");
  });

  it("requires a reason", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => insertUser(ctx, "newop", "recruiter", 1));
    const outcome = await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "newop", reason: "  " }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(outcome).toContain("reason_required");
  });

  it("revoke returns an operator to recruiter and is audited too", async () => {
    const w = await buildWorld();
    await w.t.mutation(internal.authz.operators.revoke, { provider: "stand-in", subject: "operator", reason: "left the team" });
    expect((await w.t.run((ctx) => ctx.db.get(w.ids.operator)))?.role).toBe("recruiter");
    const log = await w.t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(log.map((row) => row.action)).toEqual(["operator.revoke"]);
  });

  it("revoke refuses someone who is not an operator", async () => {
    const w = await buildWorld();
    const outcome = await w.t.mutation(internal.authz.operators.revoke, { provider: "stand-in", subject: "recruiter", reason: "x" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(outcome).toContain("not_operator");
  });

  it("loses operator authorization on the very next call after revoke", async () => {
    const w = await buildWorld();
    const request = { op: "operator.companyMetadata", companyId: w.ids.company } as const;
    const ask = () => w.t.withIdentity(who("operator")).run((ctx) => authorize(ctx, request));
    expect((await ask()).allowed).toBe(true);
    await w.t.mutation(internal.authz.operators.revoke, { provider: "stand-in", subject: "operator", reason: "left the team" });
    // The account is an employer account now, with no employer session recorded (AC1): refused before any role check.
    expect(await ask()).toEqual({ allowed: false, reason: "not_authenticated" });
  });

  it("refuses, without changing anything, a person their identity provider reported deleted", async () => {
    const w = await buildWorld();
    const target = await w.t.run((ctx) => insertUser(ctx, "gone", "recruiter"));
    await w.t.run((ctx) => ctx.db.insert("webhookEvents", { provider: "stand-in", eventId: "evt_1", type: "user.deleted", subject: "gone", occurredAt: 1, processedAt: 1 }));
    const outcome = await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "gone", reason: "x" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(outcome).toContain("identity_deleted");
    expect((await w.t.run((ctx) => ctx.db.get(target)))?.role).toBe("recruiter");
    expect(await w.t.run((ctx) => ctx.db.query("auditLog").collect())).toEqual([]);
  });

  it("still revokes the operator role of a person their identity provider reported deleted, while grant refuses them", async () => {
    const w = await buildWorld();
    await w.t.run((ctx) => ctx.db.insert("webhookEvents", { provider: "stand-in", eventId: "evt_1", type: "user.deleted", subject: "operator", occurredAt: 1, processedAt: 1 }));
    const revoked = await w.t.mutation(internal.authz.operators.revoke, { provider: "stand-in", subject: "operator", reason: "account deleted" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(revoked).toBe("ok");
    expect((await w.t.run((ctx) => ctx.db.get(w.ids.operator)))?.role).toBe("recruiter");
    const log = await w.t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(log).toEqual([expect.objectContaining({ action: "operator.revoke", targetId: w.ids.operator, reason: "account deleted" })]);
    const outcome = await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "operator", reason: "x" }).then(() => "ok", (e) => String(e.data ?? e.message));
    expect(outcome).toContain("identity_deleted");
    expect((await w.t.run((ctx) => ctx.db.get(w.ids.operator)))?.role).toBe("recruiter");
    expect(await w.t.run((ctx) => ctx.db.query("auditLog").collect())).toHaveLength(1);
  });

  it("finds the target by provider and subject, however the issuer was spelled when the link was made", async () => {
    const w = await buildWorld();
    const target = await w.t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { role: "recruiter", createdAt: 1 });
      await ctx.db.insert("identities", { provider: "stand-in", subject: "slashed", tokenIdentifier: `${ISSUER}/|slashed`, userId, createdAt: 1 });
      return userId;
    });
    await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "slashed", reason: "onboarding" });
    expect((await w.t.run((ctx) => ctx.db.get(target)))?.role).toBe("operator");
  });

  it("fails closed, without changing anything, if two identity links share a provider and subject", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      await insertUser(ctx, "dup", "recruiter", 1);
      await insertUser(ctx, "dup", "recruiter", 2);
    });
    const outcome = await w.t.mutation(internal.authz.operators.grant, { provider: "stand-in", subject: "dup", reason: "x" }).then(() => "granted", () => "refused");
    expect(outcome).toBe("refused");
    expect((await w.t.run((ctx) => ctx.db.query("users").collect())).filter((u) => u.role === "operator")).toHaveLength(1); // only the seeded operator
    expect(await w.t.run((ctx) => ctx.db.query("auditLog").collect())).toEqual([]);
  });
});
