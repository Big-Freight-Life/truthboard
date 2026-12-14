import { describe, expect, expectTypeOf, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import {
  OPERATOR_FIELDS,
  OPERATOR_NEVER,
  type AuthzRequest,
  type Capability,
  type DenyReason,
  type JobDraftCapability,
  type JobPublishCapability,
  type OperatorOperation,
  type SelfOperation,
} from "./contract";
import { onlyCompanyRows, onlyOwnRows, operatorFields, requireCapability } from "./guards";
import { authorize } from "./index";
import { buildRolesWorld, setMembership, share, who, type RolesWorld } from "./world.test-helper";

// Z2 (rev 9) acceptance: operator operations carry no candidate scope and their payloads no candidate content;
// employer operations never reach another company; self operations reach only the caller; public operations need no
// one and carry no actor. Every allow is earned; every deny checks its reason.
const ask = (w: RolesWorld, name: string | null, request: AuthzRequest) =>
  (name ? w.t.withIdentity(who(name)) : w.t).run((ctx) => authorize(ctx, request));
const denied = (reason: DenyReason) => ({ allowed: false, reason });
const capabilityOf = async (w: RolesWorld, name: string | null, request: AuthzRequest) => {
  const decision = await ask(w, name, request);
  // An assertion, so the mutation sweep counts a wrong denial as caught.
  expect(decision).toMatchObject({ allowed: true });
  return (decision as Extract<typeof decision, { allowed: true }>).capability;
};
// Fields a caller might slip into any request: none may reach a capability unless the operation defines it.
const forged = (w: RolesWorld) => ({ candidateId: w.ids.candidate, jobId: w.ids.job, companyId: w.ids.otherCompany, userId: w.ids.admin, role: "operator", via: "review" });

const OPERATOR_OPS: AuthzRequest[] = [
  { op: "instance.settings" },
  { op: "operator.aiConfig", area: "agent" },
  { op: "operator.aiConfig", area: "judgment" },
  { op: "operator.support" },
  { op: "operator.reports" },
  { op: "operator.dataRequests" },
  { op: "operator.policies" },
];
const SELF_OPS = [{ op: "self.notifications" }, { op: "self.policyAcceptance" }, { op: "self.account" }] as const;
const PUBLIC_OPS = [{ op: "public.status" }, { op: "public.policyVersions" }] as const;
const SETTINGS_OPS = ["employer.companyDataRequests", "employer.writingStyle", "employer.branding", "employer.email"] as const;
const SIGNED_IN = ["candidate", "recruiter", "admin", "manager", "viewer", "outsider", "operator"] as const;

describe("(Z2) operator operations", () => {
  it("allow only an operator, and carry no candidate, job, company or user scope", async () => {
    const w = await buildRolesWorld();
    for (const request of OPERATOR_OPS) {
      const capability = await capabilityOf(w, "operator", { ...forged(w), ...request } as AuthzRequest);
      const expected: Record<string, unknown> = { op: request.op, actor: { userId: w.ids.operator, role: "operator", sessionType: "operator-web" } };
      if (request.op === "operator.aiConfig") expected.area = request.area;
      expect(capability).toEqual(expected);
      for (const name of ["candidate", "recruiter", "admin", "manager", "viewer", "outsider"]) expect(await ask(w, name, request)).toEqual(denied("wrong_role"));
      expect(await ask(w, null, request)).toEqual(denied("not_authenticated"));
      expect(await ask(w, "nobody", request)).toEqual(denied("needs_role"));
    }
  });

  it("payloads carry only the listed fields, never evidence, excerpt text, identity or the candidate's request wording", async () => {
    const w = await buildRolesWorld();
    const row = {
      _id: "r1",
      status: "with_employer",
      receivedAt: 10,
      dueAt: 20,
      companyId: w.ids.company,
      candidateId: w.ids.candidate,
      requestText: "Please look again at my Python evidence",
      evidence: [{ excerptText: "def main(): ..." }],
      candidateName: "Ada",
    };
    for (const request of OPERATOR_OPS) {
      const capability = (await capabilityOf(w, "operator", request)) as Capability<OperatorOperation>;
      expect(() => operatorFields(capability, row, ["_id", "status", "receivedAt", "dueAt", "companyId"])).not.toThrow();
      expect(operatorFields(capability, row, ["_id", "status", "receivedAt", "dueAt", "companyId"])).toEqual({ _id: "r1", status: "with_employer", receivedAt: 10, dueAt: 20, companyId: w.ids.company });
      for (const field of ["requestText", "evidence", "candidateName", "candidateId"] as const) {
        expect(() => operatorFields(capability, row, ["status", field])).toThrow("forbidden");
      }
      // A field on no list is refused too, not only the never-list.
      expect(() => operatorFields(capability, { status: "open", message: "hello", email: "a@b.example" }, ["message"])).toThrow("forbidden");
      expect(() => operatorFields(capability, { status: "open", message: "hello", email: "a@b.example" }, ["email"])).toThrow("forbidden");
    }
  });

  it("payloads refuse nested values, so content cannot ride inside an allowed field", async () => {
    const w = await buildRolesWorld();
    const capability = (await capabilityOf(w, "operator", { op: "operator.dataRequests" })) as Capability<OperatorOperation>;
    expect(() => operatorFields(capability, { status: { text: "my words" } }, ["status"])).toThrow("forbidden");
    expect(() => operatorFields(capability, { status: ["a"] }, ["status"])).toThrow("forbidden");
    expect(() => operatorFields(capability, { status: null, dueAt: undefined }, ["status", "dueAt"])).not.toThrow();
    expect(operatorFields(capability, { status: null, dueAt: undefined }, ["status", "dueAt"])).toEqual({ status: null, dueAt: undefined });
  });

  it("payloads refuse a capability that is not for a rev 9 operator operation", async () => {
    const w = await buildRolesWorld();
    const queue = await capabilityOf(w, "operator", { op: "operator.companyQueue" });
    const settings = await capabilityOf(w, "admin", { op: "employer.companySettings", companyId: w.ids.company });
    for (const capability of [queue, settings]) expect(() => operatorFields(capability as Capability<OperatorOperation>, { status: "x" }, ["status"])).toThrow("forbidden");
  });

  it("the allow-list never names candidate content, and cannot be changed at runtime", () => {
    for (const fields of Object.values(OPERATOR_FIELDS)) for (const field of OPERATOR_NEVER) expect(fields).not.toContain(field);
    expect(Object.isFrozen(OPERATOR_FIELDS)).toBe(true);
    expect(Object.isFrozen(OPERATOR_NEVER)).toBe(true);
  });
});

describe("(Z2) employer operations never reach another company", () => {
  it("company settings tabs: Admins of the named company only", async () => {
    const w = await buildRolesWorld();
    for (const op of SETTINGS_OPS) {
      const capability = await capabilityOf(w, "admin", { ...forged(w), op, companyId: w.ids.company } as AuthzRequest);
      expect(capability).toEqual({ op, companyId: w.ids.company, companyRole: "admin", actor: { userId: w.ids.admin, role: "recruiter", sessionType: "recruiter-web" } });
      // Another company's Admin, and this company's Admin naming the other company.
      expect(await ask(w, "outsider", { op, companyId: w.ids.company })).toEqual(denied("not_a_member"));
      expect(await ask(w, "admin", { op, companyId: w.ids.otherCompany })).toEqual(denied("not_a_member"));
      expect(await ask(w, "recruiter", { op, companyId: w.ids.company })).toEqual(denied("role_cannot_review"));
      expect(await ask(w, "manager", { op, companyId: w.ids.company })).toEqual(denied("role_cannot_review"));
      expect(await ask(w, "viewer", { op, companyId: w.ids.company })).toEqual(denied("role_cannot_review"));
      for (const name of ["candidate", "operator"]) expect(await ask(w, name, { op, companyId: w.ids.company })).toEqual(denied("wrong_role"));
    }
  });

  it("company settings tabs: a removed Admin is refused", async () => {
    const w = await buildRolesWorld();
    await setMembership(w, w.ids.admin, { status: "removed" });
    for (const op of SETTINGS_OPS) expect(await ask(w, "admin", { op, companyId: w.ids.company })).toEqual(denied("membership_removed"));
  });

  it("company settings tabs stay open to an Admin while the company is suspended (no candidate data)", async () => {
    const w = await buildRolesWorld();
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status: "suspended" }));
    for (const op of SETTINGS_OPS) expect((await ask(w, "admin", { op, companyId: w.ids.company })).allowed).toBe(true);
  });

  it("candidate requests: the job's Admins and Recruiters, by review, company from the job", async () => {
    const w = await buildRolesWorld();
    const request = { op: "employer.candidateRequest", jobId: w.ids.job, candidateId: w.ids.candidate } as const;
    for (const name of ["admin", "recruiter"] as const) {
      const capability = await capabilityOf(w, name, { ...forged(w), ...request } as AuthzRequest);
      expect(capability).toEqual({ ...request, companyId: w.ids.company, via: "review", actor: { userId: w.ids[name], role: "recruiter", sessionType: "recruiter-web" } });
    }
    expect(await ask(w, "outsider", request)).toEqual(denied("not_a_member"));
    expect(await ask(w, "otherManager", request)).toEqual(denied("not_a_member"));
  });

  it("candidate requests: never a hiring manager, even with a share; every masked-read check applies", async () => {
    const w = await buildRolesWorld();
    await share(w);
    const request = { op: "employer.candidateRequest", jobId: w.ids.job, candidateId: w.ids.candidate } as const;
    expect(await ask(w, "manager", request)).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "viewer", request)).toEqual(denied("role_cannot_review"));
    expect(await ask(w, "candidate", request)).toEqual(denied("wrong_role"));
    expect(await ask(w, "operator", request)).toEqual(denied("wrong_role"));
    await w.t.run((ctx) => ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.company }));
    expect(await ask(w, "recruiter", request)).toEqual(denied("candidate_blocks_company"));
    await w.t.run((ctx) => ctx.db.patch(w.ids.company, { status: "suspended" }));
    expect(await ask(w, "recruiter", request)).toEqual(denied("company_not_approved"));
  });

  it("human ratings: Admins and Recruiters by review, a hiring manager only by share, access recorded", async () => {
    const w = await buildRolesWorld();
    for (const access of ["give", "read"] as const) {
      const request = { op: "employer.humanRating", jobId: w.ids.job, candidateId: w.ids.candidate, access } as const;
      expect(await capabilityOf(w, "recruiter", { ...forged(w), ...request } as AuthzRequest)).toEqual({ ...request, companyId: w.ids.company, via: "review", actor: { userId: w.ids.recruiter, role: "recruiter", sessionType: "recruiter-web" } });
      expect(await ask(w, "manager", request)).toEqual(denied("no_active_share"));
      expect(await ask(w, "unassigned", request)).toEqual(denied("not_assigned_to_job"));
      expect(await ask(w, "outsider", request)).toEqual(denied("not_a_member"));
      expect(await ask(w, "otherManager", request)).toEqual(denied("not_a_member"));
    }
    await share(w);
    for (const access of ["give", "read"] as const) {
      const request = { op: "employer.humanRating", jobId: w.ids.job, candidateId: w.ids.candidate, access } as const;
      expect(await capabilityOf(w, "manager", request)).toMatchObject({ access, via: "share", companyId: w.ids.company });
    }
    // A share of another candidate opens nothing for this one.
    expect(await ask(w, "manager", { op: "employer.humanRating", jobId: w.ids.job, candidateId: w.ids.otherCandidate, access: "read" })).toEqual(denied("no_active_share"));
  });

  it("row filtering keeps only the capability's company", async () => {
    const w = await buildRolesWorld();
    const capability = await capabilityOf(w, "admin", { op: "employer.branding", companyId: w.ids.company });
    const rows = [
      { companyId: w.ids.company, logo: "a" },
      { companyId: w.ids.otherCompany, logo: "b" },
    ];
    expect(onlyCompanyRows(capability, rows)).toEqual([rows[0]]);
    const self = await capabilityOf(w, "admin", { op: "self.account" });
    expect(() => onlyCompanyRows(self, rows)).toThrow("forbidden");
  });
});

describe("(Z2) self operations reach only the caller's rows", () => {
  it("every signed-in person with a role; the capability names the caller and nothing from the request", async () => {
    const w = await buildRolesWorld();
    for (const request of SELF_OPS) {
      for (const name of SIGNED_IN) {
        const capability = await capabilityOf(w, name, { ...forged(w), ...request } as AuthzRequest);
        const { actor } = capability;
        expect(capability).toEqual({ op: request.op, userId: actor?.userId, actor });
        expect(actor?.userId).toBe(w.ids[name]);
      }
      expect(await ask(w, null, request)).toEqual(denied("not_authenticated"));
      expect(await ask(w, "nobody", request)).toEqual(denied("needs_role"));
    }
  });

  it("row filtering keeps only the caller's rows", async () => {
    const w = await buildRolesWorld();
    const rows = [
      { userId: w.ids.candidate, kind: "viewed" },
      { userId: w.ids.otherCandidate, kind: "revealed" },
      { userId: w.ids.recruiter, kind: "comment" },
    ];
    for (const request of SELF_OPS) {
      const mine = (await capabilityOf(w, "candidate", request)) as Capability<SelfOperation>;
      expect(onlyOwnRows(mine, rows)).toEqual([rows[0]]);
      const theirs = (await capabilityOf(w, "recruiter", request)) as Capability<SelfOperation>;
      expect(onlyOwnRows(theirs, rows)).toEqual([rows[2]]);
    }
  });

  it("row filtering refuses a capability that is not for a self operation", async () => {
    const w = await buildRolesWorld();
    const rows = [{ userId: w.ids.candidate }];
    const candidateSelf = await capabilityOf(w, "candidate", { op: "candidate.self" });
    const support = await capabilityOf(w, "operator", { op: "operator.support" });
    for (const capability of [candidateSelf, support]) expect(() => onlyOwnRows(capability as Capability<SelfOperation>, rows)).toThrow("forbidden");
  });
});

describe("(Z2) public operations", () => {
  it("are open to anyone, signed in or not, and never carry who asked", async () => {
    const w = await buildRolesWorld();
    for (const request of PUBLIC_OPS) {
      for (const name of [null, "nobody", ...SIGNED_IN]) {
        expect(await capabilityOf(w, name, { ...forged(w), ...request } as AuthzRequest)).toEqual({ op: request.op, actor: null });
      }
    }
  });
});

describe("(Z2) writers check the access they were authorized for", () => {
  it("a draft capability is refused where publish is required, at runtime too", async () => {
    const w = await buildRolesWorld();
    const draft = await w.t.withIdentity(who("recruiter")).run(async (ctx) => {
      const decision = await authorize(ctx, { op: "employer.jobs", companyId: w.ids.company, access: "draft" });
      if (decision.allowed) expectTypeOf(decision.capability).toEqualTypeOf<JobDraftCapability>();
      return decision.allowed ? decision.capability : null;
    });
    const publish = await w.t.withIdentity(who("recruiter")).run(async (ctx) => {
      const decision = await authorize(ctx, { op: "employer.jobs", companyId: w.ids.company, access: "publish" });
      if (decision.allowed) expectTypeOf(decision.capability).toEqualTypeOf<JobPublishCapability>();
      return decision.allowed ? decision.capability : null;
    });
    expect(draft && publish).toBeTruthy();
    expect(() => requireCapability(draft!, "employer.jobs", { access: "publish" })).toThrow("forbidden");
    expect(requireCapability(publish!, "employer.jobs", { access: "publish" })).toBe(publish);
    expect(requireCapability(draft!, "employer.jobs", { access: "draft" })).toBe(draft);
    expect(() => requireCapability(publish!, "employer.companySettings", {})).toThrow("forbidden");
  });

  it("a read of job requests is refused where a decision is required", async () => {
    const w = await buildRolesWorld();
    const read = await capabilityOf(w, "admin", { op: "employer.jobRequest", companyId: w.ids.company, access: "read" });
    const decide = await capabilityOf(w, "admin", { op: "employer.jobRequest", companyId: w.ids.company, access: "decide" });
    expect(() => requireCapability(read, "employer.jobRequest", { access: "decide" })).toThrow("forbidden");
    expect(requireCapability(decide, "employer.jobRequest", { access: "decide" })).toBe(decide);
    // Every named field must match: another company's id never does.
    expect(() => requireCapability(decide, "employer.jobRequest", { access: "decide", companyId: w.ids.otherCompany as Id<"companies"> })).toThrow("forbidden");
  });
});
