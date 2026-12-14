import { describe, expect, it } from "vitest";
import { requireCandidate } from "./candidate";
import { buildWorld, who } from "./world.test-helper";

type World = Awaited<ReturnType<typeof buildWorld>>;
const run = (w: World, name: string | null) =>
  (name ? w.t.withIdentity(who(name)) : w.t).run(async (ctx) => {
    const { candidateId, capability } = await requireCandidate(ctx);
    // The capability is the candidate's own `candidate.self`, scoped to the same id.
    expect(capability.op).toBe("candidate.self");
    expect(capability.actor.userId).toBe(candidateId);
    expect(capability.candidateId).toBe(candidateId);
    return { candidateId };
  });
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));

describe("requireCandidate", () => {
  it("returns the signed-in candidate's own id, derived from the session", async () => {
    const w = await buildWorld();
    expect(await run(w, "candidate")).toEqual({ candidateId: w.ids.candidate });
    expect(await run(w, "candidate2")).toEqual({ candidateId: w.ids.otherCandidate });
  });

  it("refuses recruiters, operators, anonymous callers and users without a role, with the opaque error", async () => {
    const w = await buildWorld();
    for (const name of ["recruiter", "operator", "stranger", null]) {
      expect(await outcome(run(w, name)), String(name)).toBe("forbidden");
    }
  });

  it("works while the candidate is hidden, blocked and ineligible and every company is suspended (self-access stays open)", async () => {
    const w = await buildWorld();
    await w.t.run(async (ctx) => {
      const s = (await ctx.db.query("candidateSettings").collect()).find((row) => row.userId === w.ids.candidate)!;
      await ctx.db.patch(s._id, { visible: false });
      await ctx.db.insert("blocks", { candidateId: w.ids.candidate, companyId: w.ids.company });
      await ctx.db.patch(w.ids.company, { status: "suspended" });
    });
    expect(await run(w, "candidate")).toEqual({ candidateId: w.ids.candidate });
  });
});
