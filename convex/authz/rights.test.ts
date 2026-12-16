import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { AuthzRequest, MembershipRole, Operation } from "./contract";
import { authorize, OPERATIONS } from "./index";
import { RIGHT_NAMES, rightsFor, type Right, type RightName } from "./rights";
import { assignRound, buildRolesWorld, grant, share, who, type RolesWorld } from "./world.test-helper";

// The roles matrix (rights.ts) must say exactly what authorize enforces (spec 6b, 6h). For every role and right, this
// probes authorize in a fresh world and works out which Right the role really has.
const holder: Record<MembershipRole, { name: string; id: (w: RolesWorld) => Id<"users"> }> = {
  admin: { name: "admin", id: (w) => w.ids.admin },
  recruiter: { name: "recruiter", id: (w) => w.ids.recruiter },
  hiring_manager: { name: "manager", id: (w) => w.ids.manager },
  viewer: { name: "viewer", id: (w) => w.ids.viewer },
};

// (Z2) Every operation any probe asks about. The last test fails if an operation authorize knows was never probed, so
// a new operation cannot be added without saying here which roles may use it.
const probed = new Set<Operation>();
const ask = (w: RolesWorld, name: string, request: AuthzRequest) => {
  probed.add(request.op);
  return w.t.withIdentity(who(name)).run((ctx) => authorize(ctx, request));
};
const allowed = async (w: RolesWorld, name: string, request: AuthzRequest) => (await ask(w, name, request)).allowed;
const plain = async (w: RolesWorld, name: string, request: AuthzRequest): Promise<Right> => ((await allowed(w, name, request)) ? "yes" : "no");

/** "yes" if allowed outright; `gated` if denied until `unlock` runs and allowed after; "no" if denied either way. */
async function gated(w: RolesWorld, name: string, request: AuthzRequest, gate: Right, unlock: () => Promise<unknown>): Promise<Right> {
  if (await allowed(w, name, request)) return "yes";
  await unlock();
  return (await allowed(w, name, request)) ? gate : "no";
}

/** `gated` over several requests at once: each must be allowed or denied together, before and after `unlock`. */
async function gatedAll(w: RolesWorld, name: string, requests: AuthzRequest[], gate: Right, unlock: () => Promise<unknown>): Promise<Right | "inconsistent"> {
  const all = async () => {
    const results: boolean[] = [];
    for (const request of requests) results.push(await allowed(w, name, request));
    return results.every(Boolean) ? true : results.some(Boolean) ? null : false;
  };
  const before = await all();
  if (before === null) return "inconsistent";
  if (before) return "yes";
  await unlock();
  const after = await all();
  return after === null ? "inconsistent" : after ? gate : "no";
}

/** Every probe behind one right must agree, or the right does not state the real rule. */
const agree = (results: Right[]): Right | "inconsistent" => (results.every((r) => r === results[0]) ? results[0]! : "inconsistent");

async function setAccess(w: RolesWorld, userId: Id<"users">, status: "active" | "removed") {
  await w.t.run(async (ctx) => {
    for (const row of await ctx.db.query("jobAccess").collect()) if (row.userId === userId) await ctx.db.patch(row._id, { status });
  });
}

async function observe(role: MembershipRole, right: RightName): Promise<Right | "inconsistent"> {
  const w = await buildRolesWorld();
  const { name } = holder[role];
  const me = holder[role].id(w);
  // Every holder is assigned to the job, so job assignment never hides a right unless the probe removes it.
  await w.t.run(async (ctx) => {
    for (const userId of [w.ids.admin, w.ids.recruiter, w.ids.viewer]) await ctx.db.insert("jobAccess", { companyId: w.ids.company, jobId: w.ids.job, userId, status: "active" });
  });
  const { job, candidate, company } = w.ids;
  const feedback = (access: "give" | "read") => ({ op: "employer.interviewFeedback", jobId: job, candidateId: candidate, roundId: w.ids.round, access }) as const;
  switch (right) {
    case "readEvidence": {
      const review = agree([
        await plain(w, name, { op: "employer.maskedCandidates", jobId: job }),
        await plain(w, name, { op: "employer.maskedCandidate", jobId: job, candidateId: candidate }),
      ]);
      if (review !== "no") return review;
      return gated(w, name, { op: "employer.sharedCandidate", jobId: job, candidateId: candidate }, "shared", () => share(w, { manager: me }));
    }
    case "reveal":
      await grant(w, me);
      return plain(w, name, { op: "employer.identity", jobId: job, candidateId: candidate });
    case "share":
      return plain(w, name, { op: "employer.share", jobId: job, candidateId: candidate, hiringManagerId: w.ids.manager });
    case "comment":
      return gated(w, name, { op: "employer.comment", jobId: job, candidateId: candidate }, "shared", () => share(w, { manager: me }));
    case "giveInterviewFeedback":
    case "readInterviewFeedback":
      await grant(w, w.ids.recruiter);
      await share(w, { manager: me });
      return gated(w, name, feedback(right === "giveInterviewFeedback" ? "give" : "read"), "assignedRound", () => assignRound(w, me));
    case "writeJobRequests":
      return plain(w, name, { op: "employer.jobRequest", companyId: company, access: "write" });
    case "readJobRequests": {
      const decision = await ask(w, name, { op: "employer.jobRequest", companyId: company, access: "read" });
      if (!decision.allowed) return "no";
      // The reader shows a hiring manager only their own requests.
      return decision.capability.companyRole === "hiring_manager" ? "own" : "yes";
    }
    case "approveJobRequests":
      return plain(w, name, { op: "employer.jobRequest", companyId: company, access: "decide" });
    case "manageJobs":
      return agree([
        await plain(w, name, { op: "employer.jobs", companyId: company, access: "draft" }),
        await plain(w, name, { op: "employer.jobs", companyId: company, access: "publish" }),
      ]);
    case "seeJobResults":
      return plain(w, name, { op: "employer.results", jobId: job });
    case "seeResultsSummary":
      return plain(w, name, { op: "employer.resultsSummary", companyId: company });
    case "seeInviteTallies":
      return plain(w, name, { op: "employer.inviteTallies", jobId: job, view: "job" });
    case "seeOwnReferralCounts":
      await setAccess(w, me, "removed");
      return gated(w, name, { op: "employer.inviteTallies", jobId: job, view: "ownReferral" }, "assignedJob", () => setAccess(w, me, "active"));
    case "manageSettings":
      return plain(w, name, { op: "employer.companySettings", companyId: company });
    // Z2
    case "handleCandidateRequests":
      return plain(w, name, { op: "employer.candidateRequest", jobId: job, candidateId: candidate });
    case "rateCandidates": {
      const rating = (access: "give" | "read") => ({ op: "employer.humanRating", jobId: job, candidateId: candidate, access }) as const;
      return gatedAll(w, name, [rating("give"), rating("read")], "shared", () => share(w, { manager: me }));
    }
    case "answerDataRequests":
      return plain(w, name, { op: "employer.companyDataRequests", companyId: company });
    case "manageWritingStyle":
      return plain(w, name, { op: "employer.writingStyle", companyId: company });
    case "manageBranding":
      return plain(w, name, { op: "employer.branding", companyId: company });
    case "manageEmail":
      return plain(w, name, { op: "employer.email", companyId: company });
  }
}

describe("roles matrix", () => {
  for (const role of Object.keys(holder) as MembershipRole[]) {
    it(`${role}: the matrix matches what authorize enforces`, async () => {
      const observed: Record<string, Right | "inconsistent"> = {};
      for (const right of RIGHT_NAMES) observed[right] = await observe(role, right);
      expect(observed).toEqual(rightsFor(role));
    });
  }

  // (Z2) Operations that are not company rights: operator and candidate operations refuse every company role; the
  // caller's own rows and public pages are open to all of them.
  for (const role of Object.keys(holder) as MembershipRole[]) {
    it(`${role}: operator, candidate, self and public operations`, async () => {
      const w = await buildRolesWorld();
      const { name } = holder[role];
      const { company } = w.ids;
      const refused: AuthzRequest[] = [
        { op: "candidate.self" },
        { op: "operator.companyMetadata", companyId: company },
        { op: "operator.companyQueue" },
        { op: "operator.manageCompany", companyId: company },
        { op: "instance.settings" },
        { op: "operator.aiConfig", area: "agent" },
        { op: "operator.aiConfig", area: "judgment" },
        { op: "operator.support" },
        { op: "operator.reports" },
        { op: "operator.dataRequests" },
        { op: "operator.policies" },
        { op: "operator.home" },
      ];
      for (const request of refused) expect(await ask(w, name, request)).toEqual({ allowed: false, reason: "wrong_role" });
      const open: AuthzRequest[] = [{ op: "self.notifications" }, { op: "self.policyAcceptance" }, { op: "self.account" }, { op: "public.status" }, { op: "public.policyVersions" }, { op: "public.instance" }, { op: "public.ratingStates" }, { op: "public.invite" }];
      for (const request of open) expect(await allowed(w, name, request)).toBe(true);
      // (J1) Company setup is for a recruiter who belongs to no company: every company role already does.
      expect(await ask(w, name, { op: "employer.companySetup" })).toEqual({ allowed: false, reason: "already_member" });
    });
  }

  it("(Z2) every operation authorize knows was probed above", () => {
    expect(OPERATIONS.filter((op) => !probed.has(op))).toEqual([]);
    expect(OPERATIONS.length).toBe(39);
  });

  it("matches spec 6b", () => {
    expect(rightsFor("hiring_manager")).toMatchObject({ readEvidence: "shared", reveal: "no", share: "no", comment: "shared", writeJobRequests: "yes", readJobRequests: "own", approveJobRequests: "no", manageJobs: "no", seeJobResults: "no", seeResultsSummary: "no", manageSettings: "no" });
    expect(rightsFor("recruiter")).toMatchObject({ approveJobRequests: "no", manageSettings: "no", writeJobRequests: "no", seeResultsSummary: "no" });
    expect(Object.values(rightsFor("viewer")).every((r) => r === "no")).toBe(true);
  });

  it("gives an unknown role nothing, and cannot be changed at runtime", () => {
    const none = Object.fromEntries(RIGHT_NAMES.map((right) => [right, "no"]));
    expect(rightsFor("owner" as MembershipRole)).toEqual(none);
    expect(rightsFor("toString" as MembershipRole)).toEqual(none);
    expect(rightsFor("__proto__" as MembershipRole)).toEqual(none);
    expect(() => {
      (rightsFor("hiring_manager") as Record<string, Right>).reveal = "yes";
    }).toThrow();
    expect(rightsFor("hiring_manager").reveal).toBe("no");
  });
});
