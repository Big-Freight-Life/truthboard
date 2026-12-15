import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import { pauseRatings } from "./aiRatings";
import { authorize } from "./index";
import { buildWorld, who } from "./world.test-helper";

/**
 * (CP1) Safety check 3: every rating surface goes through one rule (`showRatings`). While an audit pause is in force,
 * or where the job's state is off, each one returns the evidence-by-requirement view: no rating, no "AI ratings on".
 *
 * The rating surfaces that exist now: the job page (`employer.jobs.get`, its `ratingsOn` line and the "enough
 * evidence" setting it gates), the editor's location list (`employer.jobs.formOptions`) and the public switch itself.
 * TODO(T2, R1, HM1, CP2, HR1): add each new surface here as its slice lands: the review list and grid, compare, the
 * candidate preview, the evidence check, the hiring manager's view and human ratings (the plan's CP1 row).
 */
type World = Awaited<ReturnType<typeof buildWorld>>;
const as = (w: World, name: string) => w.t.withIdentity(who(name));

async function surfaces(w: World) {
  const page = await as(w, "recruiter").query(api.employer.jobs.get, { jobId: w.ids.job });
  const options = await as(w, "recruiter").query(api.employer.jobs.formOptions, {});
  const texas = options.locations.find((l: { code: string }) => l.code === "TX");
  return { page: page.ratingsOn, editor: texas?.ratingsOn, anyEditor: options.locations.some((l: { ratingsOn: boolean }) => l.ratingsOn) };
}

const pause = (w: World) =>
  as(w, "operator").run(async (ctx) => {
    const decision = await authorize(ctx, { op: "operator.aiConfig", area: "judgment" });
    if (!decision.allowed) throw new Error("not allowed");
    await pauseRatings(ctx as never, decision.capability, "model");
  });

describe("CP1 every rating surface reads the switch", () => {
  it("shows no AI ratings where the operator hasn't turned the job's state on (Texas is no longer on by code)", async () => {
    const w = await buildWorld();
    expect(await surfaces(w)).toEqual({ page: false, editor: false, anyEditor: false });
  });

  it("shows AI ratings once the job's state is on", async () => {
    const w = await buildWorld();
    await as(w, "operator").mutation(api.ratings.settings.setState, { state: "TX", on: true, note: "memo" });
    expect(await surfaces(w)).toEqual({ page: true, editor: true, anyEditor: true });
  });

  it("returns the evidence-by-requirement view on every surface while paused, and again after the audit", async () => {
    const w = await buildWorld();
    await as(w, "operator").mutation(api.ratings.settings.setState, { state: "TX", on: true, note: "memo" });
    await pause(w);
    expect(await surfaces(w)).toEqual({ page: false, editor: false, anyEditor: false });
    expect(await w.t.query(api.ratings.settings.states, {})).toEqual({ onStates: ["TX"], paused: true });
    await as(w, "operator").mutation(api.ratings.settings.recordAudit, { auditor: "Fair Audit LLP", auditedOn: new Date().toISOString().slice(0, 10) });
    expect(await surfaces(w)).toEqual({ page: true, editor: true, anyEditor: true });
  });
});
