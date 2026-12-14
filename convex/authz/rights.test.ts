import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { AuthzRequest, MembershipRole } from "./contract";
import { authorize } from "./index";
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

const ask = (w: RolesWorld, name: string, request: AuthzRequest) => w.t.withIdentity(who(name)).run((ctx) => authorize(ctx, request));
const allowed = async (w: RolesWorld, name: string, request: AuthzRequest) => (await ask(w, name, request)).allowed;
const plain = async (w: RolesWorld, name: string, request: AuthzRequest): Promise<Right> => ((await allowed(w, name, request)) ? "yes" : "no");

/** "yes" if allowed outright; `gated` if denied until `unlock` runs and allowed after; "no" if denied either way. */
async function gated(w: RolesWorld, name: string, request: AuthzRequest, gate: Right, unlock: () => Promise<unknown>): Promise<Right> {
  if (await allowed(w, name, request)) return "yes";
  await unlock();
  return (await allowed(w, name, request)) ? gate : "no";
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
