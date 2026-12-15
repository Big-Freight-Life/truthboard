import { describe, expect, it } from "vitest";
import {
  CLOSE_REASONS,
  CORE_REQUIREMENTS,
  JOB_LOCATIONS,
  MAX_OWN_REQUIREMENTS,
  OWN_TOTAL_MAX,
  PERSON_RULES,
  REQUIREMENT_LIBRARY,
  balancedWeights,
  scaleWeights,
  checkJobContent,
  jobFindings,
  jobLocationLabel,
  personWording,
  publishProblems,
  ratingsOnByDefault,
  requirementBounds,
  requirementKey,
  suggestRequirements,
  unreviewedOwnRequirements,
  weightsProblem,
  OWN_REQUIREMENTS_REVIEWED,
  type JobContent,
  type JobContentInput,
} from "../src/job";
import { BOUNDS, buildDimensionSet, normalizeWeights } from "../src/scoring";

const CORE_NAMES = ["AI tool depth", "Shipped work", "AI judgment", "Recency"];
const LONG_DESC =
  "You will build and run the AI tools our support team uses every day. You will ship changes to the ticket router, " +
  "check model output before customers see it, and write up what you learned for the team. Show us a repo, a video " +
  "or a write-up of AI used in real support work. The pay range is $90,000 to $120,000 a year.";

/** A draft as the editor sends it: the core four by key only, own requirements by wording. */
function input(over: Partial<JobContentInput> = {}): JobContentInput {
  return {
    title: "Support Automation Engineer",
    description: LONG_DESC,
    location: "TX",
    city: "Austin",
    employmentType: "Full-time",
    workMode: "Hybrid",
    payMin: 90000,
    payMax: 120000,
    payPeriod: "year",
    openings: 1,
    minSamples: 2,
    requirements: [
      { kind: "core", key: "ai_tool_depth", weight: 25 },
      { kind: "core", key: "shipped_work", weight: 25 },
      { kind: "core", key: "ai_judgment", weight: 25 },
      { kind: "core", key: "recency", weight: 25 },
    ],
    ...over,
  };
}

function content(over: Partial<JobContentInput> = {}): JobContent {
  const result = checkJobContent(input(over));
  if (!("content" in result)) throw new Error(`unexpected problem ${result.problem}`);
  return result.content;
}

const own = (name: string, evidence: string, weight: number) => ({ kind: "own" as const, name, evidence, weight });
const withOwn = (owned: ReturnType<typeof own>[], coreWeights = [20, 20, 20, 20]) =>
  content({
    requirements: [
      ...["ai_tool_depth", "shipped_work", "ai_judgment", "recency"].map((key, i) => ({ kind: "core" as const, key, weight: coreWeights[i]! })),
      ...owned,
    ],
  });

describe("job locations", () => {
  it("lists U.S. states, D.C., the territories and New York City, and nothing else", () => {
    const codes = JOB_LOCATIONS.map(([code]) => code);
    expect(codes).toContain("TX");
    expect(codes).toContain("DC");
    expect(codes).toContain("PR");
    expect(codes).toContain("NYC");
    expect(codes).not.toContain("ON");
    expect(new Set(codes).size).toBe(codes.length);
    expect(jobLocationLabel("NYC", "")).toBe("New York City, New York");
    expect(jobLocationLabel("TX", "Austin")).toBe("Austin, Texas");
    expect(jobLocationLabel("CO", "  ")).toBe("Colorado");
  });
  it("turns AI ratings on only in Texas until operators manage the list (CP1); unknown codes are off", () => {
    expect(ratingsOnByDefault("TX")).toBe(true);
    for (const code of ["CO", "NYC", "CA", "", "tx", "constructor", "__proto__"]) expect(ratingsOnByDefault(code), code).toBe(false);
  });
});

describe("the four core requirements", () => {
  it("are the core dimensions, in order, with the prototype's wording and 10–50% bounds", () => {
    expect(CORE_REQUIREMENTS.map((r) => r.key)).toEqual(["ai_tool_depth", "shipped_work", "ai_judgment", "recency"]);
    expect(CORE_REQUIREMENTS.map((r) => r.name)).toEqual(CORE_NAMES);
    expect(Object.isFrozen(CORE_REQUIREMENTS)).toBe(true);
    for (const r of CORE_REQUIREMENTS) {
      expect(requirementBounds("core")).toEqual([BOUNDS.core.min * 100, BOUNDS.core.max * 100]);
      expect(Object.isFrozen(r)).toBe(true);
    }
    expect(requirementBounds("own")).toEqual([5, 20]);
    expect(MAX_OWN_REQUIREMENTS).toBe(4);
    expect(OWN_TOTAL_MAX).toBe(30);
  });

  it("are always first and keep the library wording whatever the editor sends (no API can rename or remove one)", () => {
    const sneaky = checkJobContent(
      input({
        requirements: [
          { kind: "core", key: "shipped_work", weight: 25, name: "Shipped outcomes", evidence: "Anything." } as never,
          { kind: "core", key: "ai_tool_depth", weight: 25 },
          { kind: "core", key: "ai_judgment", weight: 25 },
          { kind: "core", key: "recency", weight: 25 },
        ],
      }),
    );
    expect(sneaky).toEqual({ problem: "core_requirements" });
    const missing = checkJobContent(input({ requirements: input().requirements.slice(1) }));
    expect(missing).toEqual({ problem: "core_requirements" });
    const twice = checkJobContent(input({ requirements: [...input().requirements, { kind: "core", key: "recency", weight: 10 }] }));
    expect(twice).toEqual({ problem: "core_requirements" });
    const asOwn = content({ requirements: [...input().requirements, own("Recency", "How recent the newest approved work is.", 10)] });
    expect(asOwn.requirements[4]!.kind).toBe("own");
    expect(jobFindings(asOwn).find((f) => f.id === "req-dup")).toMatchObject({ required: true });
    const renamed = content({
      requirements: input().requirements.map((r) => ({ ...r, name: "Renamed", evidence: "Changed." }) as never),
    });
    expect(renamed.requirements.map((r) => r.name)).toEqual(CORE_NAMES);
    expect(renamed.requirements.every((r) => r.kind === "core")).toBe(true);
  });
});

describe("checking a draft", () => {
  it("keeps the fields it was given, trimmed, with keys computed on the server", () => {
    const c = content({ title: "  Support Automation Engineer  ", city: " Austin " });
    expect(c.title).toBe("Support Automation Engineer");
    expect(c.city).toBe("Austin");
    expect(c.requirements.map((r) => r.key)).toEqual(["ai_tool_depth", "shipped_work", "ai_judgment", "recency"]);
  });

  it("refuses a missing title, a location outside the U.S., bad choices and out-of-range numbers", () => {
    const cases: [Partial<JobContentInput>, string][] = [
      [{ title: "  " }, "title_required"],
      [{ title: "x".repeat(121) }, "title_too_long"],
      [{ description: "x".repeat(5001) }, "description_too_long"],
      [{ location: "ON" }, "location_invalid"],
      [{ location: "" }, "location_invalid"],
      [{ location: "__proto__" }, "location_invalid"],
      [{ city: "x".repeat(81) }, "city_too_long"],
      [{ employmentType: "Gig" }, "employment_type_invalid"],
      [{ workMode: "Anywhere" }, "work_mode_invalid"],
      [{ payPeriod: "month" as never }, "pay_period_invalid"],
      [{ openings: 0 }, "openings_invalid"],
      [{ openings: 1.5 }, "openings_invalid"],
      [{ openings: 1001 }, "openings_invalid"],
      [{ minSamples: 0 }, "min_samples_invalid"],
      [{ minSamples: 5 }, "min_samples_invalid"],
      [{ payMin: -1 }, "pay_invalid"],
      [{ payMin: 1.5 }, "pay_invalid"],
      [{ payMax: Number.POSITIVE_INFINITY }, "pay_invalid"],
      [{ payMax: 100_000_001 }, "pay_invalid"],
    ];
    for (const [over, problem] of cases) expect(checkJobContent(input(over)), problem).toEqual({ problem });
  });

  it("lets a draft keep a partial pay range and out-of-bounds weights: the clarity check and publish catch them", () => {
    expect(checkJobContent(input({ payMin: 90000, payMax: null }))).toHaveProperty("content");
    expect(checkJobContent(input({ requirements: input().requirements.map((r) => ({ ...r, weight: 70 })) }))).toHaveProperty("content");
  });

  it("refuses weights that are not whole numbers from 0 to 100", () => {
    for (const weight of [-1, 101, 2.5, Number.NaN]) {
      const reqs = input().requirements.map((r, i) => (i === 0 ? { ...r, weight } : r));
      expect(checkJobContent(input({ requirements: reqs })), String(weight)).toEqual({ problem: "weight_invalid" });
    }
  });

  it("allows at most four own requirements, each with bounded wording", () => {
    const five = [1, 2, 3, 4, 5].map((n) => own(`Requirement ${n}`, `A repo that shows thing ${n}.`, 5));
    expect(checkJobContent(input({ requirements: [...input().requirements, ...five] }))).toEqual({ problem: "too_many_requirements" });
    expect(checkJobContent(input({ requirements: [...input().requirements, own("x".repeat(61), "ok", 5)] }))).toEqual({ problem: "requirement_too_long" });
    expect(checkJobContent(input({ requirements: [...input().requirements, own("ok", "x".repeat(161), 5)] }))).toEqual({ problem: "requirement_too_long" });
    // A blank own requirement is a draft state the clarity check reports, not a save error.
    expect(checkJobContent(input({ requirements: [...input().requirements, own("", "", 5)] }))).toHaveProperty("content");
  });

  it("stores an optional weight justification only when it quotes the description word for word", () => {
    const quoted = content({ requirements: input().requirements.map((r, i) => (i === 1 ? { ...r, justification: "ship changes to the ticket router" } : r)) });
    expect(quoted.requirements[1]!.justification).toBe("ship changes to the ticket router");
    expect(quoted.requirements[0]!.justification).toBeNull();
    const spaced = content({ requirements: input().requirements.map((r, i) => (i === 1 ? { ...r, justification: "  ship   changes to the\nticket router " } : r)) });
    expect(spaced.requirements[1]!.justification).toBe("ship changes to the ticket router");
    const invented = checkJobContent(input({ requirements: input().requirements.map((r, i) => (i === 1 ? { ...r, justification: "ships every single day" } : r)) }));
    expect(invented).toEqual({ problem: "justification_not_quoted" });
    const long = checkJobContent(input({ requirements: input().requirements.map((r, i) => (i === 1 ? { ...r, justification: LONG_DESC } : r)) }));
    expect(long).toEqual({ problem: "justification_too_long" });
  });
});

describe("requirement keys", () => {
  it("come from the wording: library wording keeps its library key, any edit makes a new one", () => {
    const lib = REQUIREMENT_LIBRARY.find((l) => l.key === "dashboards")!;
    expect(requirementKey(lib.name, lib.evidence)).toBe("custom_dashboards");
    expect(requirementKey(`  ${lib.name.toUpperCase()} `, lib.evidence.replace(/ /g, "  "))).toBe("custom_dashboards");
    const edited = requirementKey("Alert rules", lib.evidence);
    expect(edited).toMatch(/^custom_w[0-9a-f]{24}$/);
    expect(requirementKey("Alert rules", lib.evidence)).toBe(edited);
    expect(requirementKey("Alert rules", "Something else.")).not.toBe(edited);
    // Every key is a valid company-defined dimension id for core buildDimensionSet.
    expect(buildDimensionSet([{ id: edited }, { id: "custom_dashboards" }]).ok).toBe(true);
    for (const l of REQUIREMENT_LIBRARY) expect(buildDimensionSet(l.core ? [] : [{ id: requirementKey(l.name, l.evidence) }]).ok, l.key).toBe(true);
  });

  it("are stored as visible text: spaces trimmed and invisible characters removed, so an invisible-only name is empty", () => {
    const job = withOwn([own("  ​Alert rules​ ", " ‍A rule other people rely on. ", 10), own("​⁠", "Evidence.", 10)], [20, 20, 20, 10]);
    const [alert, blank] = job.requirements.slice(4);
    expect(alert).toMatchObject({ name: "Alert rules", evidence: "A rule other people rely on." });
    expect(blank!.name).toBe("");
    expect(jobFindings(job).map((f) => f.id)).toContain("req-name");
  });

  it("restoring the library wording restores the key, so assessments come back", () => {
    const c = withOwn([own("Alert rules", "Rules that decide what gets flagged for a person.", 5)]);
    const lib = REQUIREMENT_LIBRARY.find((l) => l.key === "exception_flags")!;
    const back = withOwn([own(lib.name, lib.evidence, 5)]);
    expect(c.requirements[4]!.key).not.toBe("custom_exception_flags");
    expect(back.requirements[4]!.key).toBe("custom_exception_flags");
  });

  it("never lets an own requirement take a core key, even with core wording", () => {
    const core = CORE_REQUIREMENTS[0]!;
    expect(requirementKey(core.name, core.evidence)).not.toBe(core.key);
    expect(requirementKey(core.name, core.evidence).startsWith("custom_")).toBe(true);
  });
});

describe("scaling emphasis to fit (the one-click fix for out-of-range weights)", () => {
  const K4 = ["core", "core", "core", "core"] as const;
  const K6 = ["core", "core", "core", "core", "own", "own"] as const;
  it("keeps the recruiter's proportions as far as the bounds allow, in whole percents that publish", () => {
    // Over 100% in total: scaled down in proportion.
    expect(scaleWeights([...K4], [30, 30, 20, 30])).toEqual([28, 27, 18, 27]);
    // One over its range: held at the limit, the rest taken up by the others.
    expect(scaleWeights([...K4], [60, 20, 10, 10])).toEqual([50, 24, 13, 13]);
    expect(scaleWeights([...K4], [1, 1, 1, 1])).toEqual([25, 25, 25, 25]);
    expect(scaleWeights([...K4], [40, 30, 20, 10])).toEqual([40, 30, 20, 10]);
    const own = scaleWeights([...K6], [10, 10, 10, 10, 40, 40]);
    expect(weightsProblem([...K6], own)).toBeNull();
    expect(own.slice(4)).toEqual([15, 15]);
    for (const w of [[0, 0, 0, 0, 100, 0], [33, 33, 33, 1, 0, 0], [7, 13, 29, 51, 3, 97], [50, 50, 50, 50, 20, 20]]) {
      const scaled = scaleWeights([...K6], w);
      expect(weightsProblem([...K6], scaled), w.join()).toBeNull();
    }
  });

  it("spreads evenly when there is nothing to scale", () => {
    expect(scaleWeights([...K4], [0, 0, 0, 0])).toEqual(balancedWeights([...K4]));
    expect(scaleWeights([...K6], [Number.NaN, 1, 1, 1, 1, 1])).toEqual(balancedWeights([...K6]));
    expect(scaleWeights([...K4], [25, 25, 25])).toEqual(balancedWeights([...K4]));
  });
});

describe("person wording (shared with requests, comments and feedback)", () => {
  it("flags wording about the person, with the category, as the prototype's rules", () => {
    const flagged: [string, string][] = [
      ["Culture fit", "whether someone fits in"],
      ["Young and energetic", "age"],
      ["Positive personality", "personality"],
      ["Native English speaker", "a personal characteristic"],
      ["Someone under 30 years old who ships", "age"],
      ["Recent college grads", "age"],
      ["A rock star coder", "personality"],
      ["Well-groomed", "appearance"],
      ["Physically fit", "a personal characteristic"],
    ];
    for (const [text, what] of flagged) expect(personWording(text)?.what, text).toBe(what);
    expect(personWording("Young and energetic")?.word).toBe("Young");
  });

  it("reads text as a person sees it, so zero-width and fullwidth characters can't hide a word", () => {
    expect(personWording("you\u200Bng and energetic")?.what).toBe("age");
    expect(personWording("\uFF59\uFF4F\uFF55\uFF4E\uFF47")?.what).toBe("age");
    expect(personWording("cul\u00ADture fit")?.what).toBe("whether someone fits in");
    expect(personWording("Nat\u2060ive English speaker")?.what).toBe("a personal characteristic");
    expect(personWording(42 as never)).toBeNull();
    // Known limit: lookalike letters from other scripts and spaced-out letters are not caught.
    expect(personWording("\u0443oung")).toBeNull();
    expect(personWording("y o u n g")).toBeNull();
  });

  it("does not flag work wording that only looks similar", () => {
    for (const text of ["A user-friendly dashboard other people rely on.", "Code that handles race conditions under load.", "Shipped work", "Pages that load fast"]) {
      expect(personWording(text), text).toBeNull();
    }
  });

  it("is a frozen list of rules", () => {
    expect(Object.isFrozen(PERSON_RULES)).toBe(true);
    expect(PERSON_RULES.length).toBe(5);
  });
});

describe("weights", () => {
  it("a new job's core four spread evenly to 100%", () => {
    expect(balancedWeights(["core", "core", "core", "core"])).toEqual([25, 25, 25, 25]);
  });

  it("spreads evenly within the bounds, and never gives own requirements more than 30% together", () => {
    const cases: ("core" | "own")[][] = [
      ["core", "core", "core", "core", "own"],
      ["core", "core", "core", "core", "own", "own"],
      ["core", "core", "core", "core", "own", "own", "own"],
      ["core", "core", "core", "core", "own", "own", "own", "own"],
    ];
    for (const kinds of cases) {
      const w = balancedWeights(kinds);
      expect(w.reduce((a, b) => a + b, 0), kinds.join()).toBe(100);
      expect(weightsProblem(kinds, w), kinds.join()).toBeNull();
    }
    expect(balancedWeights(["core", "core", "core", "core", "own"])).toEqual([20, 20, 20, 20, 20]);
    expect(balancedWeights(["core", "core", "core", "core", "own", "own", "own", "own"])).toEqual([18, 18, 18, 18, 7, 7, 7, 7]);
  });

  it("agrees with core normalizeWeights: valid weights are exactly those it accepts unchanged", () => {
    const kinds: ("core" | "own")[] = ["core", "core", "core", "core", "own", "own"];
    const ok = [20, 20, 20, 20, 10, 10];
    expect(weightsProblem(kinds, ok)).toBeNull();
    const ids = ["ai_tool_depth", "shipped_work", "ai_judgment", "recency", "custom_a", "custom_b"];
    const norm = normalizeWeights(Object.fromEntries(ids.map((id, i) => [id, ok[i]! / 100])), [{ id: "custom_a" }, { id: "custom_b" }]);
    expect(norm.ok && !norm.adjusted).toBe(true);
  });

  it("names what is wrong: a weight out of its bounds, own over 30%, or not 100% in total", () => {
    const kinds: ("core" | "own")[] = ["core", "core", "core", "core", "own", "own", "own", "own"];
    expect(weightsProblem(kinds, [15, 15, 15, 15, 10, 10, 10, 10])).toBe("own_total");
    expect(weightsProblem(["core", "core", "core", "core"], [55, 15, 15, 15])).toBe("out_of_bounds");
    expect(weightsProblem(["core", "core", "core", "core"], [9, 31, 30, 30])).toBe("out_of_bounds");
    expect(weightsProblem(["core", "core", "core", "core", "own"], [20, 20, 20, 19, 21])).toBe("out_of_bounds");
    expect(weightsProblem(["core", "core", "core", "core", "own"], [20, 20, 20, 20, 4])).toBe("out_of_bounds");
    expect(weightsProblem(["core", "core", "core", "core"], [25, 25, 25, 24])).toBe("total");
    expect(weightsProblem(["core", "core", "core", "core"], [25, 25, 25])).toBe("total");
    // The boundaries themselves are allowed.
    expect(weightsProblem(["core", "core", "core", "core"], [50, 20, 20, 10])).toBeNull();
    expect(weightsProblem(["core", "core", "core", "core", "own", "own"], [20, 20, 20, 10, 20, 10])).toBeNull();
  });
});

describe("the clarity check", () => {
  const ids = (c: JobContent) => jobFindings(c).map((f) => f.id);
  const required = (c: JobContent) => jobFindings(c).filter((f) => f.required).map((f) => f.id);

  it("finds nothing in a clear job", () => {
    expect(jobFindings(content())).toEqual([]);
    expect(publishProblems(content())).toEqual([]);
  });

  it("blocks age and appearance wording in the description or title, with the prototype's fix for its own words", () => {
    const young = content({ description: `${LONG_DESC} We want someone young and energetic.` });
    const age = jobFindings(young).find((f) => f.id === "age")!;
    expect(age).toMatchObject({ required: true, title: "Describe the work, not the person", from: "young and energetic", to: "collaborative" });
    const grad = content({ description: `${LONG_DESC} Recent grads welcome.` });
    expect(jobFindings(grad).find((f) => f.id === "age")).toMatchObject({ required: true });
    expect(jobFindings(grad).find((f) => f.id === "age")?.to).toBeUndefined();
    expect(required(content({ title: "Young Support Engineer" }))).toContain("age");
    expect(required(content({ description: `${LONG_DESC} Must be well-groomed.` }))).toContain("appearance");
  });

  it("shows personality, fit and personal-characteristic words in the description as suggestions, so an EEO statement still publishes", () => {
    const eeo = content({
      description: `${LONG_DESC} We hire without regard to race, religion, gender, national origin or family status, and we want a passionate team player who is a culture fit.`,
    });
    const person = jobFindings(eeo).filter((f) => f.id.startsWith("person-"));
    expect(person.length).toBeGreaterThan(0);
    expect(person.every((f) => !f.required)).toBe(true);
    expect(publishProblems(eeo)).toEqual([]);
  });

  it("lets an equal-opportunity statement name age, while wording that prefers an age still blocks", () => {
    const eeo = content({ description: `${LONG_DESC} We hire regardless of race, religion, age or disability, and people of all ages are welcome.` });
    expect(publishProblems(eeo)).toEqual([]);
    expect(jobFindings(eeo).find((f) => f.id === "person-age")).toMatchObject({ required: false });
    expect(jobFindings(eeo).find((f) => f.id === "age")).toBeUndefined();
    // A bare "age" doesn't hide a preference elsewhere in the text.
    for (const extra of ["We want someone young.", "Recent grads preferred.", "Must be under 30 years old.", "Ideal for millennials."]) {
      const both = content({ description: `${LONG_DESC} We hire regardless of age. ${extra}` });
      expect(required(both), extra).toContain("age");
      expect(jobFindings(both).find((f) => f.id === "person-age"), extra).toBeUndefined();
    }
    // In a requirement, any age wording is still a must-fix.
    expect(required(withOwn([own("Age-appropriate energy", "Someone of the right age.", 10)], [25, 25, 20, 20]))).toContain("req-person-4");
  });

  describe("age wording is exempt only inside an equal-opportunity statement, and only without numbers (re-review of J2)", () => {
    const blocks = (sentence: string) => required(content({ description: `${LONG_DESC} ${sentence}` })).includes("age");
    const exempt = (sentence: string) => {
      const c = content({ description: `${LONG_DESC} ${sentence}` });
      return !required(c).includes("age") && jobFindings(c).some((f) => f.id === "person-age" && !f.required);
    };

    it("blocks an age preference written with an age word", () => {
      for (const s of ["Candidates aged 25-35 preferred.", "Age 21 to 30 only.", "Ages 20-30.", "Ideal age: under 30.", "We hire regardless of age. Must be under 30."]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("blocks age limits and ranges near an age word, even inside an equal-opportunity statement", () => {
      for (const s of [
        "We hire regardless of race, age 18 to 30, or disability.",
        "We hire without regard to race, religion or age 40 and over.",
        "Open to people of all ages 21+.",
        "The age range for this role is fixed.",
        "There is an age limit.",
        "Age requirement applies.",
        "Applicants must be of age 18.",
        "Applicants between the ages of 20 and 30.",
        "Applicants under the age of 30.",
        "We hire regardless of age. All applicants must be under 30.",
        "Applicants should be 25-35 years, whatever their age.",
        "Must be under 30 years.",
        "Only 18+ regardless of age.",
        "Must be under 30. We hire regardless of age.",
        "Open to people of all ages over twenty.",
        "People of all ages — twenties preferred.",
        // Only "age" itself can be part of a statement: other age words in the same place still block.
        "Open to all youthful applicants.",
        "We hire regardless of race, gender or youthful looks.",
      ]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("blocks a bare age word outside an equal-opportunity statement (when in doubt, must-fix)", () => {
      for (const s of ["Age matters for this role.", "We consider age.", "Aged applicants welcome.", "Tell us your age.", "We hire regardless of experience. Age is considered."]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("lets each form of equal-opportunity statement name age", () => {
      for (const s of [
        "We hire regardless of race, religion, age or disability.",
        "We hire without regard to race, color, religion, sex, national origin, age, disability or veteran status.",
        "Applicants are considered irrespective of age or disability.",
        "Everyone is welcome no matter their age or background.",
        "People of all ages are welcome.",
        "We welcome applicants of any age.",
        // A number in an earlier sentence is not part of the statement.
        "Starting pay is $90,000. People of all ages are welcome.",
      ]) {
        expect(exempt(s), s).toBe(true);
      }
    });

    it("doesn't stretch a statement past its trait list or its sentence", () => {
      expect(blocks("We hire regardless of where you live, how you work, what you studied, which tools you prefer or your age.")).toBe(true);
      expect(blocks("We pay fairly regardless of location; age is a factor.")).toBe(true);
    });

    it("leaves experience and durations in years alone (round 3)", () => {
      for (const s of [
        "You have over 5 years of experience in support.",
        "Over 3 years in a support role helps.",
        "We answer in under 2 hours.",
        "You bring over 5 years' experience in support.",
        "You bring over 3 years’ experience in support.",
        "You bring over 10 years' experience in support.",
        "For over 10 years, we've built tools for carriers.",
        "Over 3 years building tools is a plus.",
        "Over 30 years building tools for carriers.",
        "We have been around for over 20 years.",
      ]) {
        expect(blocks(s), s).toBe(false);
      }
    });

    it("blocks an age given in years: years old, of age, yrs old, or a person being under or over N years", () => {
      for (const s of ["Applicants under 30 years old.", "Applicants must be 30 years of age or younger.", "Applicants over 21 yrs old.", "A 30-year-old applicant.", "Must be under 30 years.", "Applicants should be over 40 years.", "Ideal age: under 30 years.", "Applicants under 30 years in age."]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("blocks under, over, below, above, younger than or older than a two-digit or spelled-out age (round 3)", () => {
      for (const s of [
        "Applicants must be under 30.",
        "Candidates over 50 need not apply.",
        "Applicants above 45 will not be considered.",
        "Applicants below 25 are preferred.",
        "Must be younger than 40.",
        "No one older than forty-five, please.",
        "Ideal for someone under thirty.",
        "Applicants must be under twenty-five.",
        "Ideal for people in their twenties.",
        "Best for someone in their late thirties.",
        "Great for someone in their 20s.",
        "A good fit for the mid-forties.",
      ]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("leaves counts and measures after under or over alone (round 3)", () => {
      for (const s of [
        "Expect over 40 hours a week in launch months.",
        "You lift boxes under 50 lbs.",
        "We serve over 20 countries.",
        "Our team is over 30 people.",
        "We have over 50 employees.",
        "Replies take under 15 minutes.",
        "Uptime above 99% is the goal.",
        "Drive under 20 miles a day.",
        "Spend under 30 dollars a month.",
        // Round 4: "of", large numbers and any plural noun are counts.
        "We have worked with over 20 companies.",
        "We received over 50 applicants last month.",
        "Our app serves over 10 million users.",
        "Over 30 of our customers renewed.",
        "Keep summaries under 25 words.",
        "We review over 40 candidates a week.",
        "Over 20 thousand tickets a year.",
      ]) {
        expect(blocks(s), s).toBe(false);
      }
    });

    it("still blocks an age after under or over when a person is meant (round 4)", () => {
      for (const s of [
        "Candidates over 50 need not apply.",
        "Applicants must be under 30.",
        "Over 50 is too old for this role.",
        "Nobody over 50 gets hired.",
        "Anyone under 30 qualifies.",
        "Applicants over 30 years will not be considered.",
        "Not for over 40 year olds.",
      ]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("blocks an equal-opportunity age word followed in its own sentence by a number, range or preference word (round 3)", () => {
      for (const s of [
        "We hire regardless of age, but candidates should ideally be 25 to 35.",
        "We hire regardless of age, though in practice we look for someone still early in a career and preferably younger.",
        "We hire regardless of age, but only some will fit.",
        "We hire regardless of age, though we prefer a long runway.",
        "We hire regardless of age, and 3 of our hires were new to support.",
        "We hire regardless of age, but ideally someone early in a career.",
        "We hire regardless of age, and most hires are around thirty.",
      ]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("blocks an age-shaped next sentence after an equal-opportunity age word (round 4)", () => {
      for (const s of [
        "We hire regardless of age. Younger applicants are preferred.",
        "We hire regardless of age. Applicants older than most of the team may find the pace hard.",
        "We hire regardless of age. Applicants 25 to 35 get priority.",
        "We hire regardless of age. Applicants 25-35 get priority.",
        "We hire regardless of age. Applicants 21+ only.",
        "People of all ages are welcome. Those twenty to thirty get priority.",
        "People of all ages are welcome. Only those between twenty and thirty will be interviewed.",
        "People of all ages are welcome. Twenties preferred.",
        "We hire regardless of age. We prefer candidates around 30.",
        "We hire regardless of age. Ideally, candidates are around thirty-five.",
        "We hire regardless of age. Must be under 30.",
        "We hire regardless of age. 21+ only.",
        "People of all ages are welcome. Twenty to thirty is our sweet spot.",
      ]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("lets ordinary boilerplate follow an equal-opportunity statement (round 4)", () => {
      for (const s of [
        "We hire without regard to race, age or disability. Contact hr@example.com or call 555-0100 for accommodations.",
        "We hire without regard to race, age or disability. We only consider applicants authorized to work in the U.S.",
        "We hire without regard to race, age or disability. Benefits include a 401k after 90 days.",
        "We hire without regard to race, age or disability. Preferred qualifications are listed above.",
        "We hire without regard to race, age or disability. 10+ years of experience is a plus.",
        "We hire regardless of age. Strong candidates are ideally strong writers.",
        "We hire regardless of age. We prefer candidates with 10 years of experience.",
        "We hire regardless of age. Ideally you have shipped over 20 projects.",
        // Two sentences on, the statement stands on its own.
        "People of all ages are welcome. We value craft. Only the work counts.",
        "People of all ages are welcome. We value craft. Our teams have 10 to 12 people.",
        "People of all ages are welcome. We value craft. The company was founded in the 90s.",
      ]) {
        expect(exempt(s), s).toBe(true);
      }
    });

    it("blocks a person followed closely by a two-digit range, NN+ or 'who are NN', with no age word (J2 follow-up)", () => {
      for (const s of [
        "Applicants 25-35 only.",
        "Applicants 25 to 35 only.",
        "Applicants 25–35 preferred.",
        "We want people who are 28.",
        "We want someone who is 30.",
        "Candidates 21+ only.",
        "You are 28 or younger.",
        "Applicants must be 18 or older.",
        "Applicants 25 to 35 years.",
        "Candidates 25-35 years of age.",
        "Hires 25 to 35 year olds.",
        "Ideal candidates are 25-35.",
        "Ideally you are 28.",
        "You're 28, ideally.",
        "You are twenty-eight, ideally.",
        "Candidates 25-35 preferred as interns.",
        "Candidates 21+ years old.",
        "Applicants twenty to thirty.",
        "Applicants twenty-five to thirty-five only.",
        "We want people who are twenty-eight.",
        // Straight after the person word, a range needs its noun or unit next, with no words between (round 2).
        "Applicants 25-35 should send resumes.",
        "Candidates 25-35 get priority interviews.",
        "Applicants 25 to 35 receive offers.",
        "Ideally you are 25 to 35.",
        "We want candidates who will be 28.",
        "We hire 25-35 year olds.",
        "Hires 25-35 only.",
        // "hire" as a verb still blocks a range that isn't a count (round 3).
        "We hire 25-35 only.",
        "They hire 25-35 only.",
        // "New hires" is a noun, not the verb.
        "New hires 25-35 get mentors.",
        "Applicants 25 to 35 of age.",
        "We hire regardless of age. Applicants 25 to 35 get priority.",
      ]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("lets a count or measure follow a number near a person (J2 follow-up)", () => {
      for (const s of [
        "You will work 32-40 hours a week.",
        "Applicants 25-35 hours a week.",
        "Candidates with 20+ years of experience.",
        "Candidates with 10-15 years in sales.",
        "Someone with 10+ years' experience.",
        "Someone with 10+ years’ experience.",
        "You'll lead 10-15 engineers.",
        "We have 10-15 people on the team.",
        "You manage 25-35 accounts.",
        "You will handle 20+ tickets daily.",
        "You will earn $50-60 per hour.",
        "You will earn 50-60 per hour.",
        "You'll be 40 minutes from downtown.",
        "Our hires are 60% remote.",
        "Our hires are 50/50 remote and onsite.",
        "Candidates from 2020 to 2024.",
        "Candidates with 10-15 of our certifications.",
        "You will join our team. 10 to 12 is the usual size.",
        "Thank you. 10 to 12 is the usual team size.",
        "You will earn $50-60, depending on experience.",
        "You will earn $50-60 an hour.",
        "You will earn 50-60 an hour.",
        "You will earn 15-25.50 per hour.",
        "Hires earn $50-60, depending on experience.",
        "Hires earn 15-25.50, depending on experience.",
        "Hires handle 20+ inbound tickets.",
        "Talk to applicants. 10 to 12 is the usual team size.",
        "Candidates with 10-15 years' experience.",
        "Pay starts at over 15 an hour.",
        "Pay starts at over 15 per hour.",
        // "you" counts only as "you are NN" / "you're NN"; a person noun's number may have two words before its noun.
        "You will lead 10-15 team members.",
        "You will handle 20-30 inbound tickets.",
        "You'll make 40-50 outbound calls a day.",
        "You will own 10-15 client accounts.",
        "You will get 15-20 vacation days.",
        "You will handle 20+ inbound tickets.",
        "You will review 20 to 30 pull requests a week.",
        "Hires get 15-20 paid vacation days.",
        // "hire" as a verb after a pronoun or "to" may have words before the count's noun (round 3).
        "We hire 10-15 summer interns.",
        "We hire 20-30 seasonal workers each year.",
        "We hire 25-30 new engineers a year.",
        "They will hire 10-12 support agents.",
        "They hire 10-15 summer interns.",
        "We plan to hire 10-12 support agents.",
        "We'll hire 15-20 contract designers.",
        "Candidates with 20+ years.",
        "Someone with 15+ yrs.",
        "You are twenty minutes from downtown.",
        "You are 15 to 20 minutes from downtown.",
        "People here are 10 to 15 minutes from the office.",
      ]) {
        expect(blocks(s), s).toBe(false);
      }
    });

    it("never lets a preference, limit or age word stand before a count's noun (J2 follow-up, round 2)", () => {
      for (const word of ["only", "preferred", "ideally", "are", "is", "be", "who", "or", "and", "to", "than", "under", "over", "older", "year", "years", "yrs", "old", "olds", "younger", "aged", "ages"]) {
        const s = `We seek candidates, ideally 25-35 ${word} as interns.`;
        expect(blocks(s), s).toBe(true);
      }
    });

    it("blocks a number then 'and/or under, over, younger, older, below or above' (J2 follow-up, round 2)", () => {
      for (const s of [
        "Applicants 30 and under.",
        "Candidates 50 and over.",
        "Applicants 30 or younger.",
        "Applicants thirty and under.",
        "Candidates 40 or older.",
        "Applicants 30 or below.",
        "Hires 21 and above only.",
        "Candidates must be 40 or over.",
        "Roles suit someone 30 or younger.",
        "We look for 40 or older.",
        "We look for thirty or older.",
        "Applicants ideally 40 or over.",
      ]) {
        expect(blocks(s), s).toBe(true);
      }
      for (const s of [
        "Items $30 and under ship free.",
        "We answer within 30 or under minutes.",
        "Teams of 10 or more.",
        // Under, over, below and above need a person word close before the number (round 3).
        "Orders of 50 and over ship free.",
        "Maintain a CSAT of 90 and above.",
        "Hit quality scores of 95 or above.",
        "Keep uptime at 99 and above.",
        "Temperatures of 60 and below.",
        // A unit after the comparison is a measure, even with a person word close by.
        "Hires live 30 or under miles away.",
        "Candidates type 60 and above words a minute.",
      ]) {
        expect(blocks(s), s).toBe(false);
      }
    });

    it("blocks 'under 30s' and 'the over-50s' (J2 follow-up)", () => {
      for (const s of ["Under 30s only.", "Under-30s preferred.", "The over-50s need not apply.", "Applicants under 30s preferred.", "Ideal for the under 30’s."]) {
        expect(blocks(s), s).toBe(true);
      }
      for (const s of ["Over 10s of thousands of users.", "Response under 30 seconds."]) {
        expect(blocks(s), s).toBe(false);
      }
    });

    it("lets a unit follow a person's under/over N, but not bare years (J2 follow-up)", () => {
      for (const s of ["New hires under 90 days get a mentor.", "Candidates under 50 miles from the office.", "Candidates over 10 years of experience preferred.", "Workers over 40 hours a week get overtime."]) {
        expect(blocks(s), s).toBe(false);
      }
      for (const s of ["Candidates over 50 need not apply.", "Applicants over 30 years.", "Applicants under 30 years of age.", "Nobody over 50, please."]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("lets 'older systems' and a count range follow an equal-opportunity statement (J2 follow-up)", () => {
      for (const s of [
        "We hire regardless of age. We maintain older systems.",
        "We hire regardless of age. You will modernize older codebases.",
        "We hire regardless of age. We have 10 or 12 offices.",
        "We hire regardless of age. Teams of 10-15 engineers.",
      ]) {
        expect(exempt(s), s).toBe(true);
      }
      for (const s of [
        "We hire regardless of age. Older applicants may struggle.",
        "We hire regardless of age. We prefer younger.",
        "We hire regardless of age. A younger team suits us.",
        "We hire regardless of age. 25 to 35 year olds preferred.",
      ]) {
        expect(blocks(s), s).toBe(true);
      }
    });

    it("lets a long standard equal-opportunity list name age (round 3)", () => {
      for (const s of [
        "We hire without regard to race, color, religion, creed, sex, sexual orientation, gender identity, gender expression, national origin, ancestry, age, disability, genetic information or veteran status.",
        "Employment decisions are made regardless of race, color, religion, creed, sex, sexual orientation, gender identity, gender expression, pregnancy, national origin, ancestry, citizenship, marital status, age or disability.",
        // The list runs from the last lead before the age word.
        "We hire regardless of how long you have been working, and without regard to race or age.",
      ]) {
        expect(exempt(s), s).toBe(true);
      }
      // A list item longer than three words is not a trait; a list doesn't run past 25 traits or hold a number.
      expect(blocks("We hire regardless of where you live, which tools you prefer to use, or age.")).toBe(true);
      const many = Array.from({ length: 26 }, (_, i) => `trait${"abcdefghijklmnopqrstuvwxyz"[i]}`).join(", ");
      expect(blocks(`We hire regardless of ${many} or age.`)).toBe(true);
      expect(blocks("We hire regardless of 2 races, color, religion, creed, sex or age.")).toBe(true);
    });
  });

  it("requires a full pay range in every location, Texas included", () => {
    const desc = LONG_DESC.replace(" The pay range is $90,000 to $120,000 a year.", "");
    for (const location of ["TX", "CO", "NYC"]) {
      const none = content({ location, description: desc, payMin: null, payMax: null });
      expect(jobFindings(none).find((f) => f.id === "pay"), location).toMatchObject({ required: true, title: "Add a concrete pay range" });
    }
    expect(required(content({ description: desc, payMin: 90000, payMax: null }))).toContain("pay-range");
    expect(required(content({ description: desc, payMin: 120000, payMax: 90000 }))).toContain("pay-range");
    expect(required(content({ description: desc, payMin: 0, payMax: 0 }))).toContain("pay-range");
    expect(ids(content({ description: desc, payMin: 90000, payMax: 90000 }))).not.toContain("pay");
    // Unlike the prototype, a range written only in the description doesn't count: "$0 to $0" would pass. The
    // structured minimum and maximum are what candidates are shown, so they are required.
    expect(required(content({ payMin: null, payMax: null }))).toContain("pay");
    expect(required(content({ description: `${desc} Pay is $0 to $0.`, payMin: null, payMax: null }))).toContain("pay");
    expect(required(content({ payMin: 0, payMax: 50000 }))).toContain("pay-range");
  });

  it("requires at least 40 words, and suggests saying what evidence helps and dropping hype labels", () => {
    expect(jobFindings(content({ description: "Short brief." })).find((f) => f.id === "length")).toMatchObject({ required: true });
    const plain = content({ description: LONG_DESC.replace("Show us a repo, a video or a write-up of AI used in real support work. ", "") });
    expect(jobFindings(plain).find((f) => f.id === "proof")).toMatchObject({ required: false, to: "Show us a video, repo or write-up of AI used in real support work." });
    const hype = jobFindings(content({ description: `${LONG_DESC} Join as a ninja.` })).find((f) => f.id === "hype");
    expect(hype).toMatchObject({ required: false, from: "ninja", to: "skilled" });
  });

  it("reports requirement problems as must-fix: blank, duplicate, person wording and weights", () => {
    expect(required(withOwn([own("", "", 5)], [25, 25, 25, 20]))).toContain("req-name");
    expect(required(withOwn([own("Queue tooling", "", 5)], [25, 25, 25, 20]))).toContain("req-desc");
    expect(required(withOwn([own("Queue tooling", "A tool.", 5), own("queue  TOOLING", "Another tool.", 5)], [25, 25, 20, 20]))).toContain("req-dup");
    const person = withOwn([own("Team player", "A passionate team player.", 20)]);
    const f = jobFindings(person).find((x) => x.id === "req-person-4")!;
    expect(f).toMatchObject({ required: true, title: "Describe the work, not the person" });
    expect(f.text).toMatch(/Requirement 5 \(“Team player”\) uses “Team player”/);
    expect(required(withOwn([own("A", "a.", 10), own("B", "b.", 10), own("C", "c.", 10), own("D", "d.", 10)], [15, 15, 15, 15]))).toContain("req-own-total");
    expect(required(content({ requirements: input().requirements.map((r) => ({ ...r, weight: 30 })) }))).toContain("weights");
  });

  it("publish refuses while a must-fix stands, and lists only must-fix ids", () => {
    const c = content({ description: "Short brief.", payMin: null, payMax: null });
    expect(publishProblems(c)).toEqual(expect.arrayContaining(["length", "pay"]));
    expect(publishProblems(c)).not.toContain("proof");
  });

  it("never uses ranking, fit or combined-score wording in any finding", () => {
    const messy = content({ description: "Young rockstar wanted, culture fit.", payMin: 5, payMax: null, requirements: [...input().requirements.map((r) => ({ ...r, weight: 18 })), own("", "", 28)] });
    const text = jobFindings(messy).map((f) => `${f.title} ${f.text}`).join(" ").replace(/“[^”]*”/g, "");
    expect(text).not.toMatch(/overall (score|rating)|combined|average|total score|\b(qualified|unqualified|recommended|rank(ed|ing)?)\b/i);
  });
});

describe("requirement suggestions", () => {
  it("suggests library requirements matching the description, never a core one, nothing already on the job", () => {
    const desc = "Build dashboards for dock scheduling and automate the exception alerts our shift leads get.";
    const s = suggestRequirements(desc, [], []);
    expect(s.fromDescription).toBe(true);
    for (const k of ["dashboards", "ops_automation", "exception_flags"]) expect(s.list.map((l) => l.key)).toContain(k);
    expect(s.list.some((l) => l.core)).toBe(false);
    expect(s.list.length).toBeLessThanOrEqual(6);
    const lib = REQUIREMENT_LIBRARY.find((l) => l.key === "dashboards")!;
    const after = suggestRequirements(desc, [{ name: lib.name, evidence: lib.evidence }], ["ops_automation"]);
    expect(after.list.map((l) => l.key)).not.toContain("dashboards");
    expect(after.list.map((l) => l.key)).not.toContain("ops_automation");
    const renamed = suggestRequirements(desc, [{ name: "reporting and DASHBOARDS", evidence: "Different." }], []);
    expect(renamed.list.map((l) => l.key)).not.toContain("dashboards");
  });

  it("never suggests a core requirement, even when the description uses its words, and shows at most six", () => {
    const desc = "Ship AI models that escalate to human review. Support tickets, automation scripts, dashboards, alerts, "
      + "tests, APIs, data checks, documentation, and work with shift leads.";
    const s = suggestRequirements(desc, [], []);
    expect(s.fromDescription).toBe(true);
    expect(s.list.map((l) => l.key)).toEqual(["custom_support_ops", "ops_automation", "dashboards", "exception_flags", "testing", "integrations"]);
    // Dismissing some brings the next matches in, still never a core one.
    const more = suggestRequirements(desc, [], ["custom_support_ops", "ops_automation"]);
    expect(more.list.map((l) => l.key)).toEqual(["dashboards", "exception_flags", "testing", "integrations", "data_quality", "written_explanation"]);
  });

  it("falls back to the common requirements when the description matches none", () => {
    const s = suggestRequirements("", [], []);
    expect(s.fromDescription).toBe(false);
    expect(s.list.some((l) => l.core)).toBe(false);
    expect(s.list.every((l) => l.common)).toBe(true);
    expect(s.list.length).toBeGreaterThan(0);
  });

  it("library wording passes the person-wording check", () => {
    for (const l of REQUIREMENT_LIBRARY) expect(personWording(`${l.name} ${l.evidence}`), l.key).toBeNull();
  });
});

describe("closing", () => {
  it("has exactly two reasons", () => {
    expect([...CLOSE_REASONS]).toEqual(["filled", "other"]);
  });
});

describe("the reviewer gate for own requirements (spec 8.5 C1)", () => {
  it("lists own requirements without a review of their exact wording; core ones never need one", () => {
    const c = withOwn([own("Queue tooling", "Internal tools that cut repeat queue work.", 10), own("Alert rules", "Rules for what gets flagged.", 10)], [20, 20, 20, 20]);
    const [a, b] = [c.requirements[4]!.key, c.requirements[5]!.key];
    expect(unreviewedOwnRequirements(c, new Set())).toEqual([a, b]);
    expect(unreviewedOwnRequirements(c, new Set([a]))).toEqual([b]);
    expect(unreviewedOwnRequirements(content(), new Set())).toEqual([]);
    // A reworded requirement has a new key, so an old review doesn't cover it.
    const reworded = withOwn([own("Queue tooling", "Tools that cut repeat queue work.", 10), own("Alert rules", "Rules for what gets flagged.", 10)], [20, 20, 20, 20]);
    expect(unreviewedOwnRequirements(reworded, new Set([a, b]))).toEqual([reworded.requirements[4]!.key]);
    expect(OWN_REQUIREMENTS_REVIEWED).toBe("own_requirements_reviewed");
  });
});
