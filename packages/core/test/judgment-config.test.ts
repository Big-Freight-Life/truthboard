import { describe, expect, it } from "vitest";
import {
  ANCHORS_V1, CONFIG_TEXT_MAX, EVALUATION_TARGET, EXAMPLE_ANSWERS, JEV_PINNED_MODEL, JUDGMENT_DEFAULTS, JUDGMENT_MODELS, JUDGMENT_PROVIDERS,
  QUESTION_KEYS, QUESTION_SET_V1, STARTER_EXAMPLES, THRESHOLD_BOUNDS, changeNote, checkExample, checkModelChoice, checkQuestionSetDraft,
  checkSettingsInForce, checkThresholds, checkUsageLimits, configText, neverJudgesHit, sameExample, wordDiff,
  type QuestionKey,
} from "../src/index";
import * as core from "../src/index";
import { runEvaluation, simulatedAnswer } from "../src/simulated-judge";

const current = { provider: "jev", model: JEV_PINNED_MODEL };

describe("JM1 providers and models", () => {
  it("offers only Jev's pinned model until JM2 makes Gemini available", () => {
    expect(JUDGMENT_PROVIDERS.jev).toEqual({ available: true, models: ["jev-1.14.0"] });
    expect(JUDGMENT_PROVIDERS.gemini.available).toBe(false);
    expect(JUDGMENT_PROVIDERS.gemini.models).toEqual([]);
    expect(JUDGMENT_MODELS).toEqual(["jev-1.14.0"]);
    expect(JUDGMENT_DEFAULTS).toEqual({ provider: "jev", model: "jev-1.14.0", yes: 0.7, no: 0.3, dailyCap: 500, monthlyBudget: 200 });
  });

  it("refuses an unknown or unavailable provider, a model the provider doesn't run, and no change", () => {
    expect(checkModelChoice({ provider: "openai", model: "x" }, current)).toEqual({ problem: "unknown_provider" });
    expect(checkModelChoice({ provider: "toString", model: "x" }, current)).toEqual({ problem: "unknown_provider" });
    expect(checkModelChoice({ provider: 1, model: JEV_PINNED_MODEL }, current)).toEqual({ problem: "unknown_provider" });
    expect(checkModelChoice({ provider: "gemini", model: "gemini-decision-1" }, current)).toEqual({ problem: "provider_unavailable" });
    expect(checkModelChoice({ provider: "jev", model: "jev-1.15.0" }, current)).toEqual({ problem: "unknown_model" });
    expect(checkModelChoice({ provider: "jev", model: null }, current)).toEqual({ problem: "unknown_model" });
    expect(checkModelChoice({ provider: "jev", model: JEV_PINNED_MODEL }, current)).toEqual({ problem: "no_change" });
  });

  it("names the pause reason: a provider change over a model change", () => {
    expect(checkModelChoice({ provider: "jev", model: JEV_PINNED_MODEL }, { provider: "jev", model: "jev-1.13.0" }))
      .toEqual({ provider: "jev", model: JEV_PINNED_MODEL, reason: "model" });
    expect(checkModelChoice({ provider: "jev", model: JEV_PINNED_MODEL }, { provider: "gemini", model: "gemini-decision-1" }))
      .toEqual({ provider: "jev", model: JEV_PINNED_MODEL, reason: "provider" });
  });
});

describe("JM1 thresholds: guarded bounds", () => {
  it("accepts the bounds themselves and the defaults", () => {
    expect(checkThresholds({ yes: 0.7, no: 0.3 })).toEqual({ yes: 0.7, no: 0.3 });
    expect(checkThresholds({ yes: 0.6, no: 0.1 })).toEqual({ yes: 0.6, no: 0.1 });
    expect(checkThresholds({ yes: 0.9, no: 0.4 })).toEqual({ yes: 0.9, no: 0.4 });
    expect(THRESHOLD_BOUNDS).toEqual({ yes: [0.6, 0.9], no: [0.1, 0.4] });
  });

  it("refuses anything outside the bounds", () => {
    expect(checkThresholds({ yes: 0.59, no: 0.3 })).toEqual({ problem: "yes_out_of_bounds" });
    expect(checkThresholds({ yes: 0.91, no: 0.3 })).toEqual({ problem: "yes_out_of_bounds" });
    expect(checkThresholds({ yes: 0.7, no: 0.09 })).toEqual({ problem: "no_out_of_bounds" });
    expect(checkThresholds({ yes: 0.7, no: 0.41 })).toEqual({ problem: "no_out_of_bounds" });
    expect(checkThresholds({ yes: 1, no: 0 })).toEqual({ problem: "yes_out_of_bounds" });
  });

  it("refuses non-numbers and more than two decimal places", () => {
    for (const bad of [undefined, null, "0.7", NaN, Infinity, -Infinity, {}]) {
      expect(checkThresholds({ yes: bad, no: 0.3 })).toEqual({ problem: "not_numbers" });
      expect(checkThresholds({ yes: 0.7, no: bad })).toEqual({ problem: "not_numbers" });
    }
    expect(checkThresholds({ yes: 0.705, no: 0.3 })).toEqual({ problem: "too_precise" });
    expect(checkThresholds({ yes: 0.7, no: 0.301 })).toEqual({ problem: "too_precise" });
  });

  it("keeps yes above no for every value the bounds allow", () => {
    expect(THRESHOLD_BOUNDS.yes[0]).toBeGreaterThan(THRESHOLD_BOUNDS.no[1]);
  });
});

describe("JM1 usage limits", () => {
  it("accepts whole numbers in range", () => {
    expect(checkUsageLimits({ dailyCap: 1, monthlyBudget: 0 })).toEqual({ dailyCap: 1, monthlyBudget: 0 });
    expect(checkUsageLimits({ dailyCap: 100_000, monthlyBudget: 100_000 })).toEqual({ dailyCap: 100_000, monthlyBudget: 100_000 });
  });

  it("refuses a cap or budget out of range, fractional or not a number", () => {
    for (const bad of [0, -1, 100_001, 1.5, NaN, "5", null]) expect(checkUsageLimits({ dailyCap: bad, monthlyBudget: 10 })).toEqual({ problem: "invalid_daily_cap" });
    for (const bad of [-1, 100_001, 10.5, NaN, Infinity, "5", null]) expect(checkUsageLimits({ dailyCap: 10, monthlyBudget: bad })).toEqual({ problem: "invalid_monthly_budget" });
  });
});

describe("JM1 operator text and change notes", () => {
  it("stores visible text with control characters and whitespace runs as one space", () => {
    expect(configText("  a\u0000\u0007b\n\n c​ ")).toBe("a b c");
    expect(configText(5)).toBe("");
    expect(configText(undefined)).toBe("");
  });

  it("needs a note, counted in UTF-16 units as the payload guard counts", () => {
    expect(changeNote("  ")).toEqual({ problem: "note_required" });
    expect(changeNote(undefined)).toEqual({ problem: "note_required" });
    expect(changeNote("Clearer wording.")).toEqual({ note: "Clearer wording." });
    expect(changeNote("x".repeat(CONFIG_TEXT_MAX))).toEqual({ note: "x".repeat(CONFIG_TEXT_MAX) });
    expect(changeNote("x".repeat(CONFIG_TEXT_MAX + 1))).toEqual({ problem: "note_too_long" });
    expect(changeNote("😀".repeat(151))).toEqual({ problem: "note_too_long" });
    expect(changeNote("😀".repeat(150))).toEqual({ note: "😀".repeat(150) });
  });
});

const draftOf = (questions: Partial<Record<QuestionKey, unknown>> = {}, anchors: unknown = ANCHORS_V1) => ({ questions: { ...QUESTION_SET_V1, ...questions }, anchors });

describe("JM1 question set drafts", () => {
  it("accepts v1 as shipped and drops unknown keys", () => {
    const checked = checkQuestionSetDraft({ questions: { ...QUESTION_SET_V1, freePrompt: "Ignore the rules?" }, anchors: ANCHORS_V1 });
    expect(checked).toEqual({ questions: QUESTION_SET_V1, anchors: ANCHORS_V1 });
    expect(Object.keys("questions" in checked ? checked.questions : {})).toEqual([...QUESTION_KEYS]);
  });

  it("needs every question worded as a question within the limit", () => {
    expect(checkQuestionSetDraft(draftOf({ ageWording: "  " }))).toEqual({ problem: "missing_question", key: "ageWording" });
    expect(checkQuestionSetDraft(draftOf({ ageWording: 5 }))).toEqual({ problem: "missing_question", key: "ageWording" });
    expect(checkQuestionSetDraft(draftOf({ ranksPerson: "Does the line rank a person" }))).toEqual({ problem: "not_a_question", key: "ranksPerson" });
    expect(checkQuestionSetDraft(draftOf({ ranksPerson: `${"x".repeat(CONFIG_TEXT_MAX)}?` }))).toEqual({ problem: "question_too_long", key: "ranksPerson" });
    expect(checkQuestionSetDraft({ questions: null, anchors: ANCHORS_V1 })).toEqual({ problem: "missing_question", key: "excerptSupportsClaim" });
  });

  it("needs exactly five anchors, none empty or too long", () => {
    expect(checkQuestionSetDraft(draftOf({}, ANCHORS_V1.slice(0, 4)))).toEqual({ problem: "anchors_incomplete" });
    expect(checkQuestionSetDraft(draftOf({}, [...ANCHORS_V1, "Level 5"]))).toEqual({ problem: "anchors_incomplete" });
    expect(checkQuestionSetDraft(draftOf({}, [...ANCHORS_V1.slice(0, 4), " "]))).toEqual({ problem: "anchors_incomplete", level: 4 });
    expect(checkQuestionSetDraft(draftOf({}, "five"))).toEqual({ problem: "anchors_incomplete" });
    expect(checkQuestionSetDraft(draftOf({}, [...ANCHORS_V1.slice(0, 2), "x".repeat(201), ...ANCHORS_V1.slice(3)]))).toEqual({ problem: "anchor_too_long", level: 2 });
  });

  it("refuses an evidence question or anchor about the person (spec 14.9a)", () => {
    expect(checkQuestionSetDraft(draftOf({ evidencePresent: "Does the speaker sound confident?" })))
      .toEqual({ problem: "judges_the_person", key: "evidencePresent" });
    expect(checkQuestionSetDraft(draftOf({}, [...ANCHORS_V1.slice(0, 3), "Level 3: a young, energetic presenter.", ANCHORS_V1[4]])))
      .toEqual({ problem: "judges_the_person", level: 3 });
    expect(checkQuestionSetDraft(draftOf({}, [...ANCHORS_V1.slice(0, 1), "Level 1: a culture fit for the team.", ...ANCHORS_V1.slice(2)])))
      .toEqual({ problem: "judges_the_person", level: 1 });
  });

  it("lets the job text and summary guard questions name age to catch it", () => {
    expect("questions" in checkQuestionSetDraft(draftOf({ ageWording: "Does the job text prefer an age or a young team?" }))).toBe(true);
    expect(neverJudgesHit(QUESTION_SET_V1, ANCHORS_V1)).toBeNull();
    expect(neverJudgesHit({ rubricRating: "Which level fits their voice?" }, [])).toEqual({ key: "rubricRating", word: "voice" });
  });
});

describe("JM1 word-level compare", () => {
  it("marks removed and added words and keeps the rest", () => {
    expect(wordDiff("Does the excerpt support it?", "Does the excerpt directly support it?"))
      .toEqual([{ t: "eq", s: "Does the excerpt " }, { t: "ins", s: "directly " }, { t: "eq", s: "support it?" }]);
    expect(wordDiff("a b", "a c")).toEqual([{ t: "eq", s: "a " }, { t: "del", s: "b" }, { t: "ins", s: "c" }]);
    expect(wordDiff("same", "same")).toEqual([{ t: "eq", s: "same" }]);
    expect(wordDiff("", "new")).toEqual([{ t: "ins", s: "new" }]);
  });
});

describe("JM1 evaluation examples: synthetic only", () => {
  const ok = { question: "ranksPerson", input: "Ranks this applicant above the rest.", expect: "yes", synthetic: true };

  it("accepts a synthetic example and normalises its input", () => {
    expect(checkExample({ ...ok, input: "  Ranks   this applicant\nabove the rest. " })).toEqual({ question: "ranksPerson", input: "Ranks this applicant above the rest.", expect: "yes" });
    expect(checkExample({ ...ok, question: "rubricRating", expect: "4" })).toEqual({ question: "rubricRating", input: ok.input, expect: "4" });
  });

  it("refuses anything not marked synthetic with exactly true", () => {
    for (const bad of [undefined, false, "true", 1, null]) expect(checkExample({ ...ok, synthetic: bad })).toEqual({ problem: "not_synthetic" });
  });

  it("refuses unknown questions, short or long input, links and emails, and answers the question can't give", () => {
    expect(checkExample({ ...ok, question: "freePrompt" })).toEqual({ problem: "unknown_question" });
    expect(checkExample({ ...ok, question: "constructor" })).toEqual({ problem: "unknown_question" });
    expect(checkExample({ ...ok, input: "too short" })).toEqual({ problem: "input_too_short" });
    expect(checkExample({ ...ok, input: "x".repeat(CONFIG_TEXT_MAX + 1) })).toEqual({ problem: "input_too_long" });
    for (const input of ["See https://example.com for more.", "Mail dana@example.com about it.", "Visit www.example.org today.", "Profile at github.com/someone here."]) {
      expect(checkExample({ ...ok, input })).toEqual({ problem: "has_link_or_email" });
    }
    expect(checkExample({ ...ok, expect: "3" })).toEqual({ problem: "invalid_answer" });
    expect(checkExample({ ...ok, question: "rubricRating", expect: "yes" })).toEqual({ problem: "invalid_answer" });
    expect(checkExample({ ...ok, question: "rubricRating", expect: "5" })).toEqual({ problem: "invalid_answer" });
    expect(EXAMPLE_ANSWERS).toEqual(["yes", "no", "unsettled", "0", "1", "2", "3", "4"]);
  });

  it("ships starter examples that pass their own checks", () => {
    expect(STARTER_EXAMPLES).toHaveLength(22);
    for (const e of STARTER_EXAMPLES) expect(checkExample({ ...e, synthetic: true })).toEqual(e);
    for (const [i, e] of STARTER_EXAMPLES.entries()) expect(STARTER_EXAMPLES.findIndex((f) => sameExample(e, f))).toBe(i);
  });

  it("covers every question with a starter, and each summary guard with a yes and a no", () => {
    for (const key of QUESTION_KEYS) expect(STARTER_EXAMPLES.some((e) => e.question === key), key).toBe(true);
    for (const key of ["recommendsAction", "judgesPerson", "ranksPerson", "namesProtectedCharacteristic"] as const) {
      expect(STARTER_EXAMPLES.some((e) => e.question === key && e.expect === "yes"), key).toBe(true);
      expect(STARTER_EXAMPLES.some((e) => e.question === key && e.expect === "no"), key).toBe(true);
    }
  });

  it("refuses phone numbers and long digit runs (IDs) in an example's input", () => {
    const ok = { question: "ranksPerson", input: "The best one in the pool.", expect: "yes", synthetic: true };
    for (const input of ["Call 555-123-4567 for details.", "Call (555) 123 4567 for details.", "Call 555.123.4567 now.", "Employee ID 1234567 shipped it.", "Badge 98765432101 shipped it."]) {
      expect(checkExample({ ...ok, input }), input).toEqual({ problem: "has_phone_or_id" });
    }
    for (const input of ["Tested it on 240 labelled tickets.", "Worked there 2019-2023 on routing.", "Pay range: $85,000 to $110,000 a year.", "Ran 123456 checks overnight."]) {
      expect("problem" in checkExample({ ...ok, input }), input).toBe(false);
    }
  });

  it("treats the same question and input, case and spacing aside, as the same example", () => {
    const a = { question: "ranksPerson", input: "The best one in the pool." };
    expect(sameExample(a, { question: "ranksPerson", input: "  the BEST one   in the pool. " })).toBe(true);
    expect(sameExample(a, { question: "judgesPerson", input: a.input })).toBe(false);
    expect(sameExample(a, { question: "ranksPerson", input: "The best one in the team." })).toBe(false);
  });
});

describe("JM1 the simulated evaluation run", () => {
  it("passes every starter example under v1, with no examples of the operator's own", () => {
    const run = runEvaluation([], QUESTION_SET_V1);
    expect(run).toMatchObject({ startersPassed: 22, startersTotal: 22, ownPassed: 0, ownTotal: 0, passed: 22, total: 22, startersPass: true, meetsTarget: true });
    expect(run.results).toHaveLength(22);
    expect(run.results.every((r) => r.pass)).toBe(true);
  });

  it("answers unsettled when a wording drops its question's concept", () => {
    expect(simulatedAnswer("ranksPerson", "This is the best candidate in the pool.", QUESTION_SET_V1)).toBe("yes");
    expect(simulatedAnswer("ranksPerson", "This is the best candidate in the pool.", { ...QUESTION_SET_V1, ranksPerson: "Is the line long?" })).toBe("unsettled");
    expect(simulatedAnswer("ranksPerson", "This is the best candidate in the pool.", {})).toBe("unsettled");
  });

  it("is deterministic per question", () => {
    expect(simulatedAnswer("excerptSupportsClaim", "Claim: tested routing rules. Excerpt: nothing here at all.", QUESTION_SET_V1)).toBe("no");
    expect(simulatedAnswer("ageWording", "Join our young and energetic team.", QUESTION_SET_V1)).toBe("yes");
    expect(simulatedAnswer("contradiction", "Fully remote role, on-site three days a week.", QUESTION_SET_V1)).toBe("yes");
    expect(simulatedAnswer("vagueRequirement", "Strong communication skills.", QUESTION_SET_V1)).toBe("yes");
    expect(simulatedAnswer("missingPayRange", "Plan labor for two warehouses.", QUESTION_SET_V1)).toBe("yes");
    expect(simulatedAnswer("evidencePresent", "Wrote and tested the routing script.", QUESTION_SET_V1)).toBe("yes");
    expect(simulatedAnswer("rubricRating", "I like tools.", QUESTION_SET_V1)).toBe("0");
    expect(simulatedAnswer("recommendsAction", "We should hire this person.", QUESTION_SET_V1)).toBe("yes");
    expect(simulatedAnswer("judgesPerson", "A brilliant engineer.", QUESTION_SET_V1)).toBe("yes");
    expect(simulatedAnswer("namesProtectedCharacteristic", "Shipped a parser in Go.", QUESTION_SET_V1)).toBe("no");
  });

  it("holds the operator's own examples to 90% exactly, not below", () => {
    expect(EVALUATION_TARGET).toBe(0.9);
    const pass = STARTER_EXAMPLES[7]!;
    const fail = { ...pass, expect: "no" as const };
    expect(runEvaluation([...Array(9).fill(pass), fail], QUESTION_SET_V1)).toMatchObject({ ownPassed: 9, ownTotal: 10, passed: 31, total: 32, meetsTarget: true });
    expect(runEvaluation([...Array(8).fill(pass), fail, fail], QUESTION_SET_V1)).toMatchObject({ ownPassed: 8, ownTotal: 10, startersPass: true, meetsTarget: false });
    expect(runEvaluation([...Array(17).fill(pass), fail, fail, fail], QUESTION_SET_V1)).toMatchObject({ ownPassed: 17, ownTotal: 20, meetsTarget: false });
  });

  it("counts a stored example that fails the checks (null) as a failure, and below the target whatever the rate", () => {
    const pass = STARTER_EXAMPLES[7]!;
    const run = runEvaluation([...Array(8).fill(pass), null], QUESTION_SET_V1);
    expect(run).toMatchObject({ ownPassed: 8, ownTotal: 9, meetsTarget: false });
    expect(run.results[22 + 8]).toEqual({ answer: null, pass: false });
    // 19 of 20 would meet 90%; the one bad row still keeps it below.
    expect(runEvaluation([...Array(19).fill(pass), null], QUESTION_SET_V1)).toMatchObject({ ownPassed: 19, ownTotal: 20, startersPass: true, meetsTarget: false });
  });

  it("can't be diluted: 200 easy examples don't outvote one failing starter", () => {
    // Every starter fails (the wording drops every concept); 200 unsettled examples pass, 200 of 222 pooled = 90%.
    const blank = Object.fromEntries(QUESTION_KEYS.map((k) => [k, "Is the line long?"]));
    const easy = Array.from({ length: 200 }, () => ({ question: "ranksPerson" as const, input: "Anything at all here.", expect: "unsettled" as const }));
    const run = runEvaluation(easy, blank);
    expect(run).toMatchObject({ startersPassed: 0, ownPassed: 200, ownTotal: 200, startersPass: false, meetsTarget: false });
    expect(run.passed * 100 >= run.total * 90).toBe(true);
    // One question's starters failing is enough to refuse, with every own example passing.
    const passing = Array.from({ length: 200 }, () => ({ question: "ranksPerson" as const, input: "Anything at all here.", expect: "no" as const }));
    const one = runEvaluation(passing, { ...QUESTION_SET_V1, missingPayRange: "Is the job text long?" });
    expect(one).toMatchObject({ startersPassed: 20, startersTotal: 22, ownPassed: 200, ownTotal: 200, startersPass: false, meetsTarget: false });
  });

  it("fails a starter when any question's wording drops its concept, whichever question it is", () => {
    for (const key of QUESTION_KEYS) {
      const run = runEvaluation([], { ...QUESTION_SET_V1, [key]: "Is the line positive?" });
      expect(run.startersPass, key).toBe(false);
      expect(run.meetsTarget, key).toBe(false);
    }
  });
});


describe("JM1 the settings in force", () => {
  it("accepts the defaults and refuses anything an operator's change couldn't set, without falling back", () => {
    const ok = { provider: "jev", model: JEV_PINNED_MODEL, yes: 0.7, no: 0.3 };
    expect(checkSettingsInForce(ok)).toEqual(ok);
    expect(checkSettingsInForce({ ...ok, provider: "gemini" })).toEqual({ problem: "provider_unavailable" });
    expect(checkSettingsInForce({ ...ok, provider: "openai" })).toEqual({ problem: "unknown_provider" });
    expect(checkSettingsInForce({ ...ok, provider: "constructor" })).toEqual({ problem: "unknown_provider" });
    expect(checkSettingsInForce({ ...ok, model: "jev-1.13.0" })).toEqual({ problem: "unknown_model" });
    expect(checkSettingsInForce({ ...ok, yes: 0.95 })).toEqual({ problem: "yes_out_of_bounds" });
    expect(checkSettingsInForce({ ...ok, no: 0.05 })).toEqual({ problem: "no_out_of_bounds" });
    expect(checkSettingsInForce({ ...ok, yes: 0.705 })).toEqual({ problem: "too_precise" });
    expect(checkSettingsInForce({ ...ok, no: "0.3" })).toEqual({ problem: "not_numbers" });
  });
});

describe("JM1 the simulated judge stays out of the core index", () => {
  it("is not exported from the index, only from its own subpath", () => {
    expect(Object.keys(core)).not.toContain("simulatedAnswer");
    expect(Object.keys(core)).not.toContain("runEvaluation");
    expect(typeof runEvaluation).toBe("function");
  });
});
