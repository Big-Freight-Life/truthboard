import { TEMPLATES, composeEmail, type TemplateKind } from "@truthboard/core";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { COMPANY_ROLES } from "./contract";
import { authorize } from "./index";
import { RIGHT_NAMES, rightsFor } from "./rights";
import { buildRolesWorld, insertUser, setMembership, who, type RolesWorld } from "./world.test-helper";

/**
 * E1 (spec 6h; prototype settings.js and test.mjs "Company settings"): Admin-only settings, enforced by the server.
 */
const EMAIL: Record<string, string> = { admin: "admin@acme.example", admin2: "ana@acme.example", recruiter: "rec@acme.example", manager: "hm@acme.example" };

async function world() {
  const w = await buildRolesWorld();
  const admin2 = await w.t.run(async (ctx) => {
    const id = await insertUser(ctx, "admin2", "recruiter");
    await ctx.db.insert("memberships", { companyId: w.ids.company, userId: id, role: "admin", status: "active" });
    for (const m of await ctx.db.query("memberships").collect()) {
      const name = Object.keys(EMAIL).find((n) => (n === "admin2" ? id : (w.ids as Record<string, unknown>)[n]) === m.userId);
      if (name && m.companyId === w.ids.company) await ctx.db.patch(m._id, { email: EMAIL[name] });
    }
    return id;
  });
  return { t: w.t, ids: { ...w.ids, admin2 } };
}
type World = Awaited<ReturnType<typeof world>>;

const as = (w: World, name: string) => w.t.withIdentity(who(name));
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const row = (w: World) => w.t.run((ctx) => ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", w.ids.company)).first());
const counts = (w: World) =>
  w.t.run(async (ctx) => ({ audit: (await ctx.db.query("auditLog").collect()).length, company: (await ctx.db.query("companyAudit").collect()).length }));
const membershipOf = (w: World, userId: Id<"users">, companyId = w.ids.company) =>
  w.t.run(async (ctx) => (await ctx.db.query("memberships").collect()).find((m) => m.userId === userId && m.companyId === companyId)!._id);
const home = async (w: World, name = "admin") => {
  const h = await as(w, name).query(api.employer.settings.home, {});
  if (h.state !== "admin") throw new Error(`expected admin, got ${h.state}`);
  return h.settings;
};
const companyAudit = (w: World) => as(w, "admin").query(api.employer.settings.audit, { companyId: w.ids.company });
const save = {
  approvals: (w: World, input: { approver: string; secondOk: boolean }, name = "admin") => as(w, name).mutation(api.employer.settings.saveApprovals, { companyId: w.ids.company, ...input }),
  template: (w: World, kind: string, subject: string, intro: string, name = "admin") => as(w, name).mutation(api.employer.settings.saveTemplate, { companyId: w.ids.company, kind, subject, intro }),
  reset: (w: World, kind: string, name = "admin") => as(w, name).mutation(api.employer.settings.resetTemplate, { companyId: w.ids.company, kind }),
  defaults: (w: World, minSamples: number, timeZone: string, name = "admin") => as(w, name).mutation(api.employer.settings.saveDefaults, { companyId: w.ids.company, minSamples, timeZone }),
};
const mayDecide = (w: World, name: string) =>
  w.t.withIdentity(who(name)).run(async (ctx) => (await authorize(ctx, { op: "employer.jobRequest", companyId: w.ids.company, access: "decide" })).allowed);

describe("only Admins can open or change settings (the server refuses, not just the page)", () => {
  it("refuses every write and read to a recruiter, a hiring manager, a viewer, another company's Admin, a candidate and an operator, changing nothing", async () => {
    const w = await world();
    const before = await counts(w);
    for (const name of ["recruiter", "manager", "viewer", "outsider", "candidate", "operator"]) {
      expect(await outcome(save.approvals(w, { approver: "any", secondOk: true }, name)), name).toBe("forbidden");
      expect(await outcome(save.template(w, "invite", "New", "New intro.", name)), name).toBe("forbidden");
      expect(await outcome(save.reset(w, "invite", name)), name).toBe("forbidden");
      expect(await outcome(save.defaults(w, 3, "America/New_York", name)), name).toBe("forbidden");
      expect(await outcome(as(w, name).query(api.employer.settings.rolesMatrix, { companyId: w.ids.company })), name).toBe("forbidden");
      expect(await outcome(as(w, name).query(api.employer.settings.audit, { companyId: w.ids.company })), name).toBe("forbidden");
    }
    expect(await row(w)).toBeNull();
    expect(await counts(w)).toEqual(before);
  });

  it("refuses an Admin who was removed from the team: every reader and writer says forbidden, changing nothing", async () => {
    const w = await world();
    const membership = await membershipOf(w, w.ids.admin2);
    await w.t.run((ctx) => ctx.db.patch(membership, { status: "removed" }));
    const before = await counts(w);
    expect(await outcome(save.approvals(w, { approver: "any", secondOk: true }, "admin2"))).toBe("forbidden");
    expect(await outcome(save.template(w, "invite", "New", "New intro.", "admin2"))).toBe("forbidden");
    expect(await outcome(save.reset(w, "invite", "admin2"))).toBe("forbidden");
    expect(await outcome(save.defaults(w, 3, "America/New_York", "admin2"))).toBe("forbidden");
    expect(await outcome(as(w, "admin2").query(api.employer.settings.rolesMatrix, { companyId: w.ids.company }))).toBe("forbidden");
    expect(await outcome(as(w, "admin2").query(api.employer.settings.audit, { companyId: w.ids.company }))).toBe("forbidden");
    expect((await as(w, "admin2").query(api.employer.settings.home, {})).state).toBe("forbidden");
    expect(await row(w)).toBeNull();
    expect(await counts(w)).toEqual(before);
  });

  it("the Settings page tells a member who isn't an Admin they can't open it, and gives anyone else nothing", async () => {
    const w = await world();
    for (const name of ["recruiter", "manager"]) expect(await as(w, name).query(api.employer.settings.home, {}), name).toEqual({ state: "not_admin" });
    for (const name of ["candidate", "operator", "viewer"]) expect(await as(w, name).query(api.employer.settings.home, {}), name).toEqual({ state: "forbidden" });
    expect(await w.t.query(api.employer.settings.home, {})).toEqual({ state: "forbidden" });
  });

  it("an Admin's settings start at the defaults: any Admin approves, no second OK, default templates, 2 samples, Central", async () => {
    const w = await world();
    const s = await home(w);
    expect(s.companyId).toBe(w.ids.company);
    expect(s.approvals.approver).toEqual({ kind: "any" });
    expect(s.approvals.secondOk).toBe(false);
    expect(s.approvals.revealers).toBe(3);
    expect(s.approvals.admins.map((a) => [a.email, a.you]).sort()).toEqual([[EMAIL.admin, true], [EMAIL.admin2, false]]);
    for (const kind of ["invite", "referral", "update"] as const) expect(s.templates[kind]).toEqual({ subject: TEMPLATES[kind].subject, intro: TEMPLATES[kind].intro, saved: false });
    expect(s.defaults).toEqual({ minSamples: 2, timeZone: "America/Chicago" });
  });
});

describe("approvals: the job-request approver", () => {
  it("names one active Admin: only they may decide job requests, and when they leave any active Admin may again", async () => {
    const w = await world();
    expect(await mayDecide(w, "admin")).toBe(true);
    const ana = await membershipOf(w, w.ids.admin2);
    await save.approvals(w, { approver: ana, secondOk: false });
    expect((await row(w))?.jobRequestApproverId).toBe(w.ids.admin2);
    expect(await mayDecide(w, "admin")).toBe(false);
    expect(await mayDecide(w, "admin2")).toBe(true);
    expect((await home(w)).approvals.approver).toEqual({ kind: "named", membershipId: ana, email: EMAIL.admin2, active: true });
    await setMembership(w as unknown as RolesWorld, w.ids.admin2, { status: "removed" });
    expect(await mayDecide(w, "admin")).toBe(true);
    expect((await home(w)).approvals.approver).toEqual({ kind: "named", membershipId: ana, email: EMAIL.admin2, active: false });
    await setMembership(w as unknown as RolesWorld, w.ids.admin2, { status: "active", role: "recruiter" });
    expect(await mayDecide(w, "admin")).toBe(true);
    expect((await home(w)).approvals.approver).toMatchObject({ kind: "named", active: false });
  });

  it("'any' clears a named approver", async () => {
    const w = await world();
    await save.approvals(w, { approver: await membershipOf(w, w.ids.admin2), secondOk: false });
    await save.approvals(w, { approver: "any", secondOk: false });
    expect((await row(w))?.jobRequestApproverId).toBeUndefined();
    expect(await mayDecide(w, "admin")).toBe(true);
  });

  it("can only name an active Admin of this company", async () => {
    const w = await world();
    const before = await counts(w);
    const otherAdmin = await membershipOf(w, w.ids.outsider, w.ids.otherCompany);
    for (const approver of [await membershipOf(w, w.ids.recruiter), await membershipOf(w, w.ids.manager), otherAdmin, "nope", ""]) {
      expect(await outcome(save.approvals(w, { approver, secondOk: false })), approver).toBe("approver_invalid");
    }
    await setMembership(w as unknown as RolesWorld, w.ids.admin2, { status: "removed" });
    expect(await outcome(save.approvals(w, { approver: await membershipOf(w, w.ids.admin2), secondOk: false }))).toBe("approver_invalid");
    expect(await row(w)).toBeNull();
    expect(await counts(w)).toEqual(before);
  });

  it("removing the named Admin from the team clears the approver, audited", async () => {
    const w = await world();
    const ana = await membershipOf(w, w.ids.admin2);
    await save.approvals(w, { approver: ana, secondOk: false });
    await as(w, "admin").mutation(api.employer.company.removeMember, { companyId: w.ids.company, membershipId: ana });
    expect((await row(w))?.jobRequestApproverId).toBeUndefined();
    const entries = await companyAudit(w);
    expect(entries.some((e) => e.area === "approvals" && e.action === "approver.cleared")).toBe(true);
  });
});

describe("approvals: a second OK before a reveal", () => {
  it("is off by default and turns on with two people who can reveal", async () => {
    const w = await world();
    expect((await home(w)).approvals.secondOk).toBe(false);
    await save.approvals(w, { approver: "any", secondOk: true });
    expect((await row(w))?.secondRevealOk).toBe(true);
    expect((await home(w)).approvals.secondOk).toBe(true);
  });

  it("needs at least two active Admins or Recruiters; turning it off is always allowed", async () => {
    const w = await world();
    await setMembership(w as unknown as RolesWorld, w.ids.admin2, { status: "removed" });
    await setMembership(w as unknown as RolesWorld, w.ids.recruiter, { role: "hiring_manager" });
    expect((await home(w)).approvals.revealers).toBe(1);
    expect(await outcome(save.approvals(w, { approver: "any", secondOk: true }))).toBe("second_ok_needs_two");
    expect((await row(w))?.secondRevealOk ?? false).toBe(false);
    await w.t.run((ctx) => ctx.db.insert("companySettings", { companyId: w.ids.company, secondRevealOk: true }));
    await save.approvals(w, { approver: "any", secondOk: false });
    expect((await row(w))?.secondRevealOk).toBe(false);
  });
});

describe("notification templates", () => {
  it("saves only the subject and intro; the required lines can never be stored, and every send still carries them", async () => {
    const w = await world();
    await save.template(w, "invite", "  Your work for {job}  ", "Hello from {company}.\r\nShow us your work for {job}.");
    const saved = (await row(w))!.templates!.invite!;
    expect(saved).toEqual({ subject: "Your work for {job}", intro: "Hello from {company}.\nShow us your work for {job}." });
    expect(Object.keys(saved).sort()).toEqual(["intro", "subject"]);
    expect((await home(w)).templates.invite).toEqual({ ...saved, saved: true });
    const body = composeEmail("invite", { job: "J", company: "C", link: "L" }, saved).body;
    for (const line of TEMPLATES.invite.locked) expect(body).toContain(line === "{link}" ? "L" : line);
  });

  it("refuses what the prototype refuses, and an unknown kind, writing nothing", async () => {
    const w = await world();
    const before = await counts(w);
    const cases: [string, string, string, string][] = [
      ["invite", "S", "", "intro_missing"],
      ["invite", "", "Intro.", "subject_missing"],
      ["invite", "S", "Taking part is mandatory.", "template_required_wording"],
      ["invite", "S", "You must share your work.", "template_required_wording"],
      ["invite", "S", "See https://example.com", "template_link"],
      ["invite", "S", "Hi {name}", "template_placeholder"],
      ["referral", "x".repeat(121), "Intro.", "subject_too_long"],
      ["update", "S", "y".repeat(601), "intro_too_long"],
      ["nope", "S", "Intro.", "template_kind_invalid"],
      ["toString", "S", "Intro.", "template_kind_invalid"],
    ];
    for (const [kind, subject, intro, code] of cases) expect(await outcome(save.template(w, kind, subject, intro)), `${kind} ${code}`).toBe(code);
    expect(await outcome(save.reset(w, "nope"))).toBe("template_kind_invalid");
    expect(await row(w)).toBeNull();
    expect(await counts(w)).toEqual(before);
  });

  it("Restore default removes the saved text; restoring an unsaved template changes nothing", async () => {
    const w = await world();
    await save.template(w, "referral", "Join {company}", "Intro for {job}.");
    await save.reset(w, "referral");
    expect((await row(w))?.templates?.referral).toBeUndefined();
    expect((await home(w)).templates.referral.saved).toBe(false);
    const before = await counts(w);
    await save.reset(w, "referral");
    await save.reset(w, "update");
    expect(await counts(w)).toEqual(before);
  });

  it("keeps each kind separate", async () => {
    const w = await world();
    await save.template(w, "update", "News about {job}", "An update from {company}.");
    const s = await home(w);
    expect(s.templates.update.saved).toBe(true);
    for (const kind of ["invite", "referral"] as TemplateKind[]) expect(s.templates[kind].saved).toBe(false);
  });
});

describe("company defaults", () => {
  it("saves 1 to 4 samples and a U.S. time zone; new jobs start with the samples", async () => {
    const w = await world();
    await save.defaults(w, 3, "America/Denver");
    expect(await row(w)).toMatchObject({ defaultMinSamples: 3, timeZone: "America/Denver" });
    expect((await home(w)).defaults).toEqual({ minSamples: 3, timeZone: "America/Denver" });
    const { jobId } = await as(w, "admin").mutation(api.employer.jobs.create, {
      companyId: w.ids.company, title: "Third role", description: "", location: "TX", city: "Austin", employmentType: "Full-time", workMode: "Hybrid", payMin: null, payMax: null, payPeriod: "year", openings: 1,
    });
    expect((await w.t.run((ctx) => ctx.db.get(jobId)))!.draft.minSamples).toBe(3);
  });

  it("refuses 0, 5, a fraction and a time zone outside the U.S.", async () => {
    const w = await world();
    for (const n of [0, 5, 2.5]) expect(await outcome(save.defaults(w, n, "America/Denver")), String(n)).toBe("min_samples_invalid");
    expect(await outcome(save.defaults(w, 2, "Europe/London"))).toBe("time_zone_invalid");
    expect(await row(w)).toBeNull();
  });
});

describe("the company audit log", () => {
  it("records every settings change by who made it, and a save that changes nothing adds nothing (prototype test)", async () => {
    const w = await world();
    const me = await membershipOf(w, w.ids.admin);
    const steps = async () => {
      await save.approvals(w, { approver: me, secondOk: true });
      await save.template(w, "update", "News about {job}", "An update from {company}.");
      await save.defaults(w, 1, "America/Denver");
      await save.reset(w, "update");
    };
    const before = await counts(w);
    await steps();
    const after = await counts(w);
    expect(after.company - before.company).toBe(5);
    expect(after.audit - before.audit).toBe(5);
    await steps();
    await save.template(w, "invite", TEMPLATES.invite.subject, TEMPLATES.invite.intro);
    expect((await counts(w)).company - before.company).toBe(7);
    const entries = await companyAudit(w);
    expect(entries.every((e) => e.actor.kind === "member" && e.actor.email === EMAIL.admin && e.actor.you)).toBe(true);
    expect(entries.map((e) => e.action).slice(0, 7).reverse()).toEqual([
      "approver.named", "secondOk.on", "template.saved", "defaults.changed", "template.reset", "template.saved", "template.reset",
    ]);
  });

  it("says what changed, old and new", async () => {
    const w = await world();
    await save.defaults(w, 1, "America/Denver");
    await save.approvals(w, { approver: await membershipOf(w, w.ids.admin2), secondOk: false });
    await save.template(w, "invite", "Your work for {job}", TEMPLATES.invite.intro);
    const [template, approver, defaults] = await companyAudit(w);
    expect(defaults).toMatchObject({ area: "defaults", action: "defaults.changed", changes: [{ field: "minSamples", from: "2", to: "1" }, { field: "timeZone", from: "America/Chicago", to: "America/Denver" }] });
    expect(approver).toMatchObject({ area: "approvals", action: "approver.named", changes: [{ field: "jobRequestApprover", from: "any", to: EMAIL.admin2 }] });
    expect(template).toMatchObject({ area: "templates", action: "template.saved", changes: [{ field: "invite.subject", from: TEMPLATES.invite.subject, to: "Your work for {job}" }] });
  });

  it("each change in one approvals save is its own entry", async () => {
    const w = await world();
    const before = await counts(w);
    await save.approvals(w, { approver: await membershipOf(w, w.ids.admin2), secondOk: true });
    expect((await counts(w)).company - before.company).toBe(2);
  });

  it("is per company: another company's Admin never sees it", async () => {
    const w = await world();
    await save.defaults(w, 4, "America/Denver");
    const theirs = await w.t.withIdentity(who("outsider")).query(api.employer.settings.audit, { companyId: w.ids.otherCompany });
    expect(theirs).toEqual([]);
  });
});

describe("the roles matrix", () => {
  it("is generated from the enforced rights (rights.test.ts compares those with authorize): one row per right, one column per role", async () => {
    const w = await world();
    const matrix = await as(w, "admin").query(api.employer.settings.rolesMatrix, { companyId: w.ids.company });
    expect(matrix.roles).toEqual([...COMPANY_ROLES]);
    expect(matrix.rows.map((r) => r.right)).toEqual([...RIGHT_NAMES]);
    for (const { right, values } of matrix.rows) for (const role of COMPANY_ROLES) expect(values[role], `${role} ${right}`).toBe(rightsFor(role)[right]);
    expect(JSON.stringify(matrix)).not.toContain("viewer");
  });

  it("matches what the settings writers enforce: only the role with manageSettings may save", async () => {
    const w = await world();
    const matrix = await as(w, "admin").query(api.employer.settings.rolesMatrix, { companyId: w.ids.company });
    const manage = matrix.rows.find((r) => r.right === "manageSettings")!.values;
    for (const [role, name] of [["admin", "admin"], ["recruiter", "recruiter"], ["hiring_manager", "manager"]] as const) {
      const result = await outcome(save.defaults(w, 2, "America/Denver", name));
      expect(result === "ok" ? "yes" : "no", role).toBe(manage[role]);
    }
  });
});

describe("no settings entry reaches a candidate", () => {
  it("a candidate's own export carries nothing from the company's settings or audit log", async () => {
    const w = await world();
    const MARK = "Zq7marker";
    await save.template(w, "invite", `${MARK} subject`, `${MARK} intro for {job}.`);
    await save.approvals(w, { approver: "any", secondOk: true });
    await save.defaults(w, 4, "Pacific/Honolulu");
    const exported = JSON.stringify(await as(w, "candidate").query(api.candidate.exportData.exportData, {}));
    expect(exported).not.toContain(MARK);
    expect(exported).not.toContain("Pacific/Honolulu");
    expect(exported).not.toMatch(/companySettings|companyAudit|secondRevealOk/);
  });

  it("the company audit writer is a leaf: it imports only generated types, and the writers that call it don't import the settings module", () => {
    const authz = join(__dirname);
    const imports = (file: string) => [...readFileSync(join(authz, file), "utf8").matchAll(/from "([^"]+)"/g)].map((m) => m[1] ?? "");
    const leaf = imports("companyAudit.ts");
    expect(leaf.length).toBeGreaterThan(0);
    expect(leaf.filter((path) => !path.startsWith("../_generated/"))).toEqual([]);
    for (const file of ["companies.ts", "instance.ts", "operatorCompanies.ts"]) expect(imports(file), file).not.toContain("./companySettings");
  });

  it("no candidate-side code reads the settings or company audit tables", () => {
    const root = join(__dirname, "..");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith(".ts") && !path.endsWith(".test.ts")) files.push(path);
      }
    };
    walk(join(root, "candidate"));
    for (const name of ["candidate.ts", "candidateAccount.ts", "notificationPrefs.ts"]) files.push(join(root, "authz", name));
    for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(/companySettings|companyAudit|companySettings\.ts/);
  });
});
