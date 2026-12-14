import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import { companyApprovalRoute, instanceMode } from "./instance";
import { buildWorld, who } from "./world.test-helper";

// Z1: instance company mode (spec 14.1) is an explicit state that company approval reads. With no recorded mode the
// instance is treated as `multiple`, so an operator reviews every company: the stricter path.
const fail = (p: Promise<unknown>) => p.then(() => "ok", (e: { data?: unknown; message?: string }) => String(e.data ?? e.message));

describe("instance mode", () => {
  it("is multiple when nothing is recorded", async () => {
    const w = await buildWorld();
    expect(await w.t.run((ctx) => instanceMode(ctx))).toBe("multiple");
  });
  it("is the recorded mode", async () => {
    for (const mode of ["single", "multiple"] as const) {
      const w = await buildWorld();
      await w.t.run((ctx) => ctx.db.insert("instanceSettings", { mode }));
      expect(await w.t.run((ctx) => instanceMode(ctx))).toBe(mode);
    }
  });
  it("is multiple when the setting is ambiguous (more than one row)", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      await ctx.db.insert("instanceSettings", { mode: "single" });
      await ctx.db.insert("instanceSettings", { mode: "single" });
    });
    expect(await w.t.run((ctx) => instanceMode(ctx))).toBe("multiple");
  });
  it("routes company approval: operator review in multiple mode, domain verification in single mode", () => {
    expect(companyApprovalRoute("multiple")).toBe("operator_review");
    expect(companyApprovalRoute("single")).toBe("domain_verification");
  });
});

describe("operator company review reads the mode", () => {
  it("refuses operator review on a single-company instance, with no change and no audit entry", async () => {
    for (const outcome of ["approved", "rejected", "needs-info"] as const) {
      const w = await buildWorld();
      await w.t.run(async (ctx) => {
        await ctx.db.insert("instanceSettings", { mode: "single" });
        await ctx.db.patch(w.ids.company, { status: "unreviewed" });
      });
      const result = await fail(w.t.withIdentity(who("operator")).mutation(api.authz.operatorCompanies.review, { companyId: w.ids.company, outcome, reason: "checked" }));
      expect(result, outcome).toBe("single_company_instance");
      expect((await w.t.run((ctx) => ctx.db.get(w.ids.company)))!.status).toBe("unreviewed");
      expect(await w.t.run((ctx) => ctx.db.query("auditLog").collect())).toHaveLength(0);
    }
  });
  it("allows operator review on a multiple-company instance, recorded or by default", async () => {
    for (const recorded of [true, false]) {
      const w = await buildWorld();
      await w.t.run(async (ctx) => {
        if (recorded) await ctx.db.insert("instanceSettings", { mode: "multiple" });
        await ctx.db.patch(w.ids.company, { status: "unreviewed" });
      });
      expect(await fail(w.t.withIdentity(who("operator")).mutation(api.authz.operatorCompanies.review, { companyId: w.ids.company, outcome: "approved", reason: "checked" }))).toBe("ok");
      expect((await w.t.run((ctx) => ctx.db.get(w.ids.company)))!.status).toBe("approved");
    }
  });
});
