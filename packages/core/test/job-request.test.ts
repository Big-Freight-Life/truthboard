import { describe, expect, it } from "vitest";
import { CORE_REQUIREMENTS, MAX_JOB_TITLE, MAX_OPENINGS, MAX_OWN_REQUIREMENTS, MAX_PAY, checkJobContent, publishProblems, weightsProblem, type JobContent } from "../src/job";
import {
  EDITABLE_REQUEST_STATES, JOB_REQUEST_ACTIONS, JOB_REQUEST_STATES, OPEN_REQUEST_STATES, REQUEST_NOTE_MAX, REQUEST_REASON_MAX, RESTARTABLE_REQUEST_STATES,
  checkDecisionNote, checkNewRequestTitle, checkRequestFields, isEditableRequest, isOpenRequest, isRestartableRequest, jobFromRequest, nextRequestState,
  requestFindings, requestPayLabel, validStartDate, type JobRequestFields, type JobRequestState,
} from "../src/job-request";

// Prototype test.mjs `rqFill`: a request ready to send.
const READY: JobRequestFields = {
  title: "Freight Exceptions Analyst",
  reason: "Overnight exception volume doubled; we need tools that decide what a person checks.",
  headcount: 2, start: "2027-03-01", location: "TX", city: "Austin", payMin: 90000, payMax: 115000, payPeriod: "year", suggestions: [],
};
const ids = (f: JobRequestFields) => requestFindings(f).map((x) => x.id);

describe("job request states (spec 6d)", () => {
  it("lists the six states and five actions", () => {
    expect([...JOB_REQUEST_STATES]).toEqual(["draft", "submitted", "changes", "approved", "declined", "withdrawn"]);
    expect([...JOB_REQUEST_ACTIONS]).toEqual(["submit", "approve", "changes", "decline", "withdraw"]);
    expect([...OPEN_REQUEST_STATES]).toEqual(["draft", "submitted", "changes"]);
    expect([...EDITABLE_REQUEST_STATES]).toEqual(["draft", "changes"]);
    expect([...RESTARTABLE_REQUEST_STATES]).toEqual(["declined", "withdrawn"]);
  });

  it("allows exactly the spec's moves and nothing else", () => {
    const allowed: Record<string, JobRequestState> = {
      "draft|submit": "submitted", "changes|submit": "submitted",
      "submitted|approve": "approved", "submitted|changes": "changes", "submitted|decline": "declined",
      "draft|withdraw": "withdrawn", "submitted|withdraw": "withdrawn", "changes|withdraw": "withdrawn",
    };
    for (const state of JOB_REQUEST_STATES) {
      for (const action of JOB_REQUEST_ACTIONS) expect(nextRequestState(state, action), `${state} ${action}`).toBe(allowed[`${state}|${action}`] ?? null);
    }
  });

  it("never reopens a decided request: approved, declined and withdrawn are final", () => {
    for (const state of ["approved", "declined", "withdrawn"] as const) for (const action of JOB_REQUEST_ACTIONS) expect(nextRequestState(state, action)).toBeNull();
  });

  it("refuses an unknown state or action, including inherited names", () => {
    expect(nextRequestState("draft", "reopen" as never)).toBeNull();
    expect(nextRequestState("draft", "constructor" as never)).toBeNull();
    expect(nextRequestState("toString" as never, "submit")).toBeNull();
    expect(nextRequestState("approved" as never, "__proto__" as never)).toBeNull();
  });

  it("names which states are editable, open and restartable", () => {
    expect(JOB_REQUEST_STATES.filter(isEditableRequest)).toEqual(["draft", "changes"]);
    expect(JOB_REQUEST_STATES.filter(isOpenRequest)).toEqual(["draft", "submitted", "changes"]);
    expect(JOB_REQUEST_STATES.filter(isRestartableRequest)).toEqual(["declined", "withdrawn"]);
  });
});

describe("checkRequestFields: what a draft may store", () => {
  it("stores a complete request as given, trimmed", () => {
    const r = checkRequestFields({ ...READY, title: "  Freight Exceptions Analyst ", reason: ` ${READY.reason}\n`, suggestions: [{ name: " Exception flagging ", evidence: " Rules. " }] });
    expect(r).toEqual({ fields: { ...READY, suggestions: [{ name: "Exception flagging", evidence: "Rules." }] } });
  });

  it("stores an incomplete draft: findings block sending, not saving", () => {
    const blank = { ...READY, title: "", reason: "", headcount: null, start: "", payMin: null, payMax: null, suggestions: [{ name: "", evidence: "" }] };
    expect("fields" in checkRequestFields(blank)).toBe(true);
    expect("fields" in checkRequestFields({ ...READY, headcount: 0 })).toBe(true);
  });

  it("refuses what can't be stored", () => {
    const cases: [Partial<JobRequestFields>, string][] = [
      [{ title: "x".repeat(MAX_JOB_TITLE + 1) }, "title_too_long"],
      [{ reason: "x".repeat(REQUEST_REASON_MAX + 1) }, "reason_too_long"],
      [{ headcount: -1 }, "headcount_invalid"],
      [{ headcount: 1.5 }, "headcount_invalid"],
      [{ headcount: MAX_OPENINGS + 1 }, "headcount_invalid"],
      [{ start: "March 1" }, "start_invalid"],
      [{ start: "2027-02-30" }, "start_invalid"],
      [{ location: "ZZ" }, "location_invalid"],
      [{ location: "constructor" }, "location_invalid"],
      [{ city: "x".repeat(81) }, "city_too_long"],
      [{ payMin: -5 }, "pay_invalid"],
      [{ payMax: MAX_PAY + 1 }, "pay_invalid"],
      [{ payMin: 1.5 }, "pay_invalid"],
      [{ payPeriod: "month" as never }, "pay_period_invalid"],
      [{ suggestions: Array.from({ length: MAX_OWN_REQUIREMENTS + 1 }, () => ({ name: "a", evidence: "b" })) }, "too_many_suggestions"],
      [{ suggestions: [{ name: "x".repeat(61), evidence: "b" }] }, "suggestion_too_long"],
      [{ suggestions: [{ name: "a", evidence: "x".repeat(161) }] }, "suggestion_too_long"],
    ];
    for (const [change, problem] of cases) expect(checkRequestFields({ ...READY, ...change }), problem).toEqual({ problem });
  });

  it("allows the limits themselves", () => {
    expect("fields" in checkRequestFields({ ...READY, title: "x".repeat(MAX_JOB_TITLE), reason: "x".repeat(REQUEST_REASON_MAX), headcount: MAX_OPENINGS, payMax: MAX_PAY, city: "x".repeat(80) })).toBe(true);
    expect("fields" in checkRequestFields({ ...READY, suggestions: Array.from({ length: MAX_OWN_REQUIREMENTS }, () => ({ name: "x".repeat(60), evidence: "x".repeat(160) })) })).toBe(true);
  });

  it("removes invisible characters before measuring and storing", () => {
    const r = checkRequestFields({ ...READY, title: "Ana​lyst", reason: "x".repeat(REQUEST_REASON_MAX) + "​" });
    expect(r).toEqual({ fields: { ...READY, title: "Analyst", reason: "x".repeat(REQUEST_REASON_MAX) } });
  });
});

describe("validStartDate", () => {
  it("accepts real dates only", () => {
    expect(validStartDate("2027-03-01")).toBe(true);
    expect(validStartDate("2028-02-29")).toBe(true);
    expect(validStartDate("2027-02-29")).toBe(false);
    expect(validStartDate("2027-13-01")).toBe(false);
    expect(validStartDate("2027-3-1")).toBe(false);
    expect(validStartDate("")).toBe(false);
    expect(validStartDate("1999-12-31")).toBe(false);
    expect(validStartDate("2000-01-01")).toBe(true);
    expect(validStartDate("2100-12-31")).toBe(true);
    expect(validStartDate("2101-01-01")).toBe(false);
  });
});

describe("requestFindings (prototype rqFindings)", () => {
  it("a complete request has none", () => {
    expect(requestFindings(READY)).toEqual([]);
  });

  it("needs the title, the reason, a headcount, a start, a location and a pay range", () => {
    expect(ids({ ...READY, title: "", reason: "", headcount: null, start: "", location: "ZZ", payMin: null, payMax: null })).toEqual(["title", "why", "headcount", "start", "loc", "pay"]);
    expect(requestFindings({ ...READY, reason: " " })[0]).toEqual({ id: "why", text: "Say why the role is needed." });
    expect(ids({ ...READY, headcount: 0 })).toEqual(["headcount"]);
    expect(ids({ ...READY, headcount: MAX_OPENINGS + 1 })).toEqual(["headcount"]);
    expect(ids({ ...READY, reason: "x".repeat(REQUEST_REASON_MAX + 1) })).toEqual(["why-long"]);
  });

  it("needs both pay amounts, above zero, with the maximum at least the minimum", () => {
    expect(ids({ ...READY, payMin: null })).toEqual(["pay"]);
    expect(ids({ ...READY, payMax: null })).toEqual(["pay"]);
    expect(ids({ ...READY, payMin: 0 })).toEqual(["pay"]);
    expect(ids({ ...READY, payMin: 120000, payMax: 115000 })).toEqual(["pay"]);
    expect(ids({ ...READY, payMin: 115000, payMax: 115000 })).toEqual([]);
    expect(requestFindings({ ...READY, payMin: null })[0]!.text).toBe("Enter a pay range: both amounts, with the maximum at least the minimum.");
  });

  // Prototype: 'wording about the person blocks a request, in its requirements, its title and its reason'.
  it("wording about the person blocks the title, the reason and each suggestion", () => {
    const why = requestFindings({ ...READY, reason: "We need a young, energetic person for the night shift." });
    expect(why.map((f) => f.id)).toEqual(["why-person"]);
    expect(why[0]!.text).toMatch(/“young” is about age, not the work\. Describe the work the role needs\./);
    expect(ids({ ...READY, title: "Rock star analyst" })).toEqual(["why-person"]);
    const req = requestFindings({ ...READY, suggestions: [{ name: "Culture fit", evidence: "Someone who fits in with the team." }] });
    expect(req.map((f) => f.id)).toEqual(["req-person-0"]);
    expect(req[0]!.text).toMatch(/Requirement 1 uses “Culture fit”, which is about whether someone fits in, not the work\./);
    expect(ids({ ...READY, suggestions: [{ name: "Night shift", evidence: "Recent graduates welcome to young teams." }] })).toEqual(["req-person-0"]);
  });

  // Prototype: 'every request carries the four core requirements, and the manager may suggest up to four of their own'.
  it("suggestions follow the job editor's rules: at most four, each named and described, all distinct", () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ name: `Skill ${i}`, evidence: "Shown in work." }));
    expect(ids({ ...READY, suggestions: five })).toEqual(["req-max"]);
    expect(ids({ ...READY, suggestions: [{ name: "Recency", evidence: "Newest work." }] })).toEqual(["req-dup"]);
    expect(ids({ ...READY, suggestions: [{ name: "  recency ", evidence: "Newest work." }] })).toEqual(["req-dup"]);
    expect(ids({ ...READY, suggestions: [{ name: "A", evidence: "x" }, { name: "a", evidence: "y" }] })).toEqual(["req-dup"]);
    expect(ids({ ...READY, suggestions: [{ name: "Dashboards", evidence: "" }] })).toEqual(["req-desc-0"]);
    expect(ids({ ...READY, suggestions: [{ name: "", evidence: "x" }] })).toEqual(["req-name-0"]);
    expect(ids({ ...READY, suggestions: [{ name: "", evidence: "" }, { name: "", evidence: "" }] })).toEqual(["req-name-0", "req-name-1"]);
    expect(requestFindings({ ...READY, suggestions: [{ name: "Dashboards", evidence: "" }] })[0]!.text).toBe("Requirement 1 needs a line on what evidence shows it.");
  });
});

describe("checkNewRequestTitle (prototype rqNew)", () => {
  it("needs a title about the work", () => {
    expect(checkNewRequestTitle("  Dock Planner ")).toEqual({ title: "Dock Planner" });
    expect(checkNewRequestTitle("  ")).toEqual({ problem: "title_required" });
    expect(checkNewRequestTitle("x".repeat(MAX_JOB_TITLE + 1))).toEqual({ problem: "title_too_long" });
    const r = checkNewRequestTitle("Rock star analyst");
    expect(r).toMatchObject({ problem: "title_person_wording", hit: { word: "Rock star", what: "personality" } });
  });
});

describe("checkDecisionNote", () => {
  it("is required, within the limit and about the work", () => {
    expect(checkDecisionNote(" Confirm the pay range with finance. ")).toEqual({ note: "Confirm the pay range with finance." });
    expect(checkDecisionNote("   ")).toEqual({ problem: "note_required" });
    expect(checkDecisionNote("x".repeat(REQUEST_NOTE_MAX))).toEqual({ note: "x".repeat(REQUEST_NOTE_MAX) });
    expect(checkDecisionNote("x".repeat(REQUEST_NOTE_MAX + 1))).toEqual({ problem: "note_too_long" });
    expect(checkDecisionNote("We want someone younger.")).toMatchObject({ problem: "note_person_wording", hit: { what: "age" } });
  });
});

describe("requestPayLabel", () => {
  it("formats a complete range per year or per hour", () => {
    expect(requestPayLabel(90000, 115000, "year")).toBe("$90,000 to $115,000 a year");
    expect(requestPayLabel(30, 45, "hour")).toBe("$30 to $45 an hour");
    expect(requestPayLabel(null, 115000, "year")).toBe("");
    expect(requestPayLabel(90000, null, "year")).toBe("");
  });
});

// Prototype: 'approving creates one unpublished draft job pre-filled from the request, and the request links to it'.
describe("jobFromRequest (prototype rqCreateJob)", () => {
  const withOwn: JobRequestFields = { ...READY, suggestions: [{ name: "Exception flagging", evidence: "Rules or tools that decide what gets flagged for a person." }] };

  it("pre-fills the draft job from the request", () => {
    const job = jobFromRequest(withOwn, 3);
    expect(job).toMatchObject({ title: "Freight Exceptions Analyst", location: "TX", city: "Austin", employmentType: "Full-time", workMode: "Hybrid", payMin: 90000, payMax: 115000, payPeriod: "year", openings: 2, minSamples: 3 });
    expect(job.description).toBe(`${READY.reason}\n\nAustin, Texas\nPay range: $90,000 to $115,000 a year.`);
  });

  it("carries the core four first, then the suggestions, emphasis spread evenly within bounds", () => {
    const job = jobFromRequest(withOwn, 2);
    const checked = checkJobContent(job);
    expect("content" in checked).toBe(true);
    const content = (checked as { content: JobContent }).content;
    expect(content.requirements.map((r) => r.name)).toEqual([...CORE_REQUIREMENTS.map((c) => c.name), "Exception flagging"]);
    expect(content.requirements.slice(0, 4).every((r) => r.kind === "core")).toBe(true);
    expect(weightsProblem(content.requirements.map((r) => r.kind), content.requirements.map((r) => r.weight))).toBeNull();
    // Only the core four when nothing was suggested.
    expect(jobFromRequest(READY, 2).requirements.map((r) => r.kind)).toEqual(["core", "core", "core", "core"]);
  });

  it("is a valid job draft for every number of suggestions, with no must-fix weight finding", () => {
    for (let n = 0; n <= MAX_OWN_REQUIREMENTS; n++) {
      const f = { ...READY, suggestions: Array.from({ length: n }, (_, i) => ({ name: `Skill ${i}`, evidence: `Work that shows skill ${i}.` })) };
      const checked = checkJobContent(jobFromRequest(f, 2));
      expect("content" in checked, String(n)).toBe(true);
      const problems = publishProblems((checked as { content: JobContent }).content);
      expect(problems.filter((p) => /weight|emphasis/i.test(p)), String(n)).toEqual([]);
    }
  });

  it("uses an hourly pay label for hourly pay", () => {
    expect(jobFromRequest({ ...READY, payMin: 30, payMax: 45, payPeriod: "hour" }, 2).description).toMatch(/Pay range: \$30 to \$45 an hour\.$/);
  });
});
