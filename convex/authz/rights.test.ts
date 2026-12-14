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

const allowed = async (w: RolesWorld, name: string, request: AuthzRequest) =>
  (await w.t.withIdentity(who(name)).run((ctx) => authorize(ctx, request))).allowed;

/** "yes" if allowed outright; `gated` if denied until `unlock` runs and allowed after; "no" if denied either way. */
async function probe(w: RolesWorld, name: string, request: AuthzRequest, gated: Right, unlock: () => Promise<unknown>): Promise<Right | "inconsistent"> {
  if (await allowed(w, name, request)) return "yes";
  await unlock();
  return (await allowed(w, name, request)) ? gated : "no";
}

async function observe(role: MembershipRole, right: RightName): Promise<Right | "inconsistent"> {
  const w = await buildRolesWorld();
  const { name } = holder[role];
  const me = holder[role].id(w);
  // Every holder is assigned to the job, so job assignment never hides a right.
  await w.t.run(async (ctx) => {
    for (const userId of [w.ids.admin, w.ids.recruiter, w.ids.viewer]) await ctx.db.insert("jobAccess", { companyId: w.ids.company, jobId: w.ids.job, userId, status: "active" });
  });
  const { job, candidate, company } = w.ids;
  switch (right) {
    case "readEvidence": {
      if (await allowed(w, name, { op: "employer.maskedCandidate", jobId: job, candidateId: candidate })) return "yes";
      const request = { op: "employer.sharedCandidate", jobId: job, candidateId: candidate } as const;
      return (await allowed(w, name, request)) ? "inconsistent" : probe(w, name, request, "shared", () => share(w, { manager: me }));
    }
    case "reveal":
      await grant(w, me);
      return (await allowed(w, name, { op: "employer.identity", jobId: job, candidateId: candidate })) ? "yes" : "no";
    case "share":
      return (await allowed(w, name, { op: "employer.share", jobId: job, candidateId: candidate, hiringManagerId: w.ids.manager })) ? "yes" : "no";
    case "comment":
      return probe(w, name, { op: "employer.comment", jobId: job, candidateId: candidate }, "shared", () => share(w, { manager: me }));
    case "interviewFeedback":
      await grant(w, w.ids.recruiter);
      await share(w, { manager: me });
      return probe(w, name, { op: "employer.interviewFeedback", jobId: job, candidateId: candidate, roundId: w.ids.round, access: "give" }, "assigned", () => assignRound(w, me));
    case "writeJobRequests":
      return (await allowed(w, name, { op: "employer.jobRequest", companyId: company, access: "write" })) ? "yes" : "no";
    case "approveJobRequests":
      return (await allowed(w, name, { op: "employer.jobRequest", companyId: company, access: "decide" })) ? "yes" : "no";
    case "manageJobs":
      return (await allowed(w, name, { op: "employer.jobs", companyId: company })) ? "yes" : "no";
    case "seeResults":
      return (await allowed(w, name, { op: "employer.results", jobId: job })) ? "yes" : "no";
    case "manageSettings":
      return (await allowed(w, name, { op: "employer.companySettings", companyId: company })) ? "yes" : "no";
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
    expect(rightsFor("hiring_manager")).toMatchObject({ readEvidence: "shared", reveal: "no", share: "no", comment: "shared", writeJobRequests: "yes", approveJobRequests: "no", manageJobs: "no", seeResults: "no", manageSettings: "no" });
    expect(rightsFor("recruiter")).toMatchObject({ approveJobRequests: "no", manageSettings: "no", writeJobRequests: "no" });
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
