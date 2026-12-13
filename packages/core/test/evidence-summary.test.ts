import { describe, expect, it } from "vitest";
import { vetSummary, type DropReason, type SummaryLine, type SummarySection } from "../src/evidence-summary";

const ctx = { approvedReceiptIds: ["r1", "r2"], hiddenTerms: ["Sam Rivera", "Northfield"] };
const line = (text: string, citations: string[] = ["r1"], section: SummarySection = "shows"): SummaryLine => ({ text, citations, section });
const reason = (l: SummaryLine, c = ctx): DropReason | "kept" => {
  const r = vetSummary([l], c);
  return r.dropped[0]?.reason ?? "kept";
};

describe("vetSummary keeps traceable, neutral lines", () => {
  it("keeps ordinary evidence statements in order", () => {
    const lines = [
      line("Escalations to tier 2 fell from 18.4% to 12.7% over six weeks."),
      line("The newest evidence is about 2 years 8 months old.", ["r2"]),
      line("Tests a router against three models on a labelled set.", ["r1", "r2"]),
    ];
    const r = vetSummary(lines, ctx);
    expect(r.kept).toEqual(lines);
    expect(r.dropped).toEqual([]);
    expect(r.complete).toBe(true);
  });
  it("returns nothing for nothing", () => {
    expect(vetSummary([], ctx)).toEqual({ kept: [], dropped: [], complete: true, uncoveredCounterEvidence: [] });
  });
  it("does not mistake ordinary words for banned ones", () => {
    for (const t of ["Reads the message queue and manages the average load.", "Shows a stage and a storage layer.", "Shortens each reply and rewrites the template."]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});

describe("each rule drops on its own", () => {
  it("empty or blank text", () => {
    expect(reason(line(""))).toBe("empty");
    expect(reason(line("   \n\t "))).toBe("empty");
    expect(reason({ text: undefined as unknown as string, citations: ["r1"], section: "shows" })).toBe("empty");
  });
  it("a missing or unknown section", () => {
    expect(reason({ text: "A neutral statement.", citations: ["r1"], section: "other" as unknown as SummarySection })).toBe("invalid_section");
    expect(reason({ text: "A neutral statement.", citations: ["r1"] } as unknown as SummaryLine)).toBe("invalid_section");
    expect(reason(line("A neutral statement.", ["r1"], "does_not_show"))).toBe("kept");
  });
  it("no citations", () => {
    expect(reason(line("A neutral statement.", []))).toBe("no_citation");
    expect(reason({ text: "A neutral statement.", citations: undefined as unknown as string[], section: "shows" })).toBe("no_citation");
  });
  it("a citation to a receipt that is not approved", () => {
    expect(reason(line("A neutral statement.", ["r9"]))).toBe("unknown_citation");
    expect(reason(line("A neutral statement.", ["r1", "r9"]))).toBe("unknown_citation");
  });
  it("a term the candidate hid, with word boundaries and case ignored", () => {
    expect(reason(line("Sam Rivera reviewed the failures."))).toBe("hidden_term");
    expect(reason(line("SAM   RIVERA reviewed them."))).toBe("hidden_term");
    expect(reason(line("Reviewed with northfield's team."))).toBe("hidden_term");
    expect(reason(line("Reviewed with Northfielder staff."))).toBe("kept");
    expect(reason(line("Reviewed with Unorthfield staff."))).toBe("kept");
    expect(reason(line("Built a sample Rivera-free tool."))).toBe("kept");
  });
  it("a hidden term hidden by invisible characters or full-width letters", () => {
    expect(reason(line("Sam\u200b Rivera reviewed it."))).toBe("hidden_term");
    expect(reason(line("Nor\u00adthfield did it."))).toBe("hidden_term");
    for (const c of ["\u00ad", "\u200b", "\u200c", "\u200d", "\u200e", "\u200f", "\u2060", "\ufeff"]) {
      expect(reason(line(`Nor${c}thfield built it.`)), JSON.stringify(c)).toBe("hidden_term");
    }
    expect(reason(line("\uff2e\uff4f\uff52\uff54\uff48\uff46\uff49\uff45\uff4c\uff44 did it."))).toBe("hidden_term");
  });
  it("every recommendation word, on its own", () => {
    const words = [
      "recommend", "recommends", "recommended", "recommending", "recommendation", "recommendations",
      "hire", "hires", "hired", "hiring", "reject", "rejects", "rejected", "rejecting", "rejection", "rejections",
      "qualified", "unqualified", "shortlist", "shortlisted",
    ];
    for (const w of words) expect(reason(line(`Notes about ${w} in the video.`)), w).toBe("recommendation_language");
  });
  it("every judging adjective and every judged noun", () => {
    for (const adj of ["best", "top", "strong", "weak", "ideal", "perfect", "poor", "good", "bad", "great"]) {
      expect(reason(line(`A ${adj} candidate for support work.`)), adj).toBe("recommendation_language");
    }
    for (const noun of ["candidate", "fit", "match", "hire", "applicant"]) {
      expect(reason(line(`A strong ${noun} overall.`)), noun).toBe("recommendation_language");
    }
  });
  it("worth-your-time and should-be phrasings", () => {
    for (const w of ["your", "the", "a"]) expect(reason(line(`Worth ${w} time.`)), w).toBe("recommendation_language");
    for (const v of ["contact", "contacted", "interview", "interviewed", "hire", "hired", "advance", "advanced", "pass", "passed"]) {
      expect(reason(line(`This person should ${v}.`)), `should ${v}`).toBe("recommendation_language");
      expect(reason(line(`This person should be ${v}.`)), `should be ${v}`).toBe("recommendation_language");
    }
  });
  it("every protected-characteristic word, on its own", () => {
    const words = [
      "gender", "sex", "sexual", "orientation", "transgender", "male", "female", "woman", "women",
      "race", "racial", "ethnic", "ethnicity", "nationality", "citizenship", "immigrant", "immigration",
      "religion", "religious", "disabled", "disability", "pregnant", "pregnancy", "married", "marital", "veteran",
      "age", "aged", "young", "younger", "youth", "elderly",
    ];
    for (const w of words) expect(reason(line(`Mentions ${w} in the video.`)), w).toBe("protected_trait_language");
    expect(reason(line("Refers to national origin."))).toBe("protected_trait_language");
  });
});

describe("order of reasons and handling of a mixed batch", () => {
  it("reports the first failing check", () => {
    expect(reason(line("", []))).toBe("empty");
    expect(reason(line("We recommend this.", []))).toBe("no_citation");
    expect(reason(line("We recommend this.", ["r9"]))).toBe("unknown_citation");
    expect(reason(line("Sam Rivera, we recommend this."))).toBe("hidden_term");
    expect(reason(line("We recommend a young person."))).toBe("recommendation_language");
  });
  it("keeps good lines and reports every dropped one with its reason", () => {
    const good = line("Builds a two-stage router.");
    const bad1 = line("We recommend this person.");
    const bad2 = line("No citation here.", []);
    const r = vetSummary([bad1, good, bad2], ctx);
    expect(r.kept).toEqual([good]);
    expect(r.dropped).toEqual([
      { line: bad1, reason: "recommendation_language" },
      { line: bad2, reason: "no_citation" },
    ]);
  });
});

describe("counter-evidence coverage survives vetting", () => {
  const withCounter = (ids: string[]) => ({ ...ctx, counterEvidenceReceiptIds: ids });
  const positive = line("Builds a two-stage router.", ["r1"]);
  const gap = (text: string, ids: string[]) => line(text, ids, "does_not_show");
  it("is complete when nothing is required", () => {
    expect(vetSummary([positive], ctx)).toMatchObject({ complete: true, uncoveredCounterEvidence: [] });
    expect(vetSummary([positive], withCounter([]))).toMatchObject({ complete: true, uncoveredCounterEvidence: [] });
  });
  it("is complete when a kept does-not-show line cites each required receipt", () => {
    const counter = gap("A later update shows escalations rising again.", ["r2"]);
    expect(vetSummary([positive, counter], withCounter(["r2"]))).toMatchObject({ complete: true, uncoveredCounterEvidence: [] });
  });
  it("is incomplete when the only does-not-show line citing the counter-evidence is dropped, even though positive lines remain", () => {
    const counter = gap("The hiring workflow shipped without a held-out test set.", ["r2"]);
    const r = vetSummary([positive, counter], withCounter(["r2"]));
    expect(r.kept).toEqual([positive]);
    expect(r.dropped.map((d) => d.reason)).toEqual(["recommendation_language"]);
    expect(r.complete).toBe(false);
    expect(r.uncoveredCounterEvidence).toEqual(["r2"]);
  });
  it("a positive line citing the same receipt does not count as coverage", () => {
    const positiveOnR2 = line("The router shipped to production.", ["r2"], "shows");
    const counter = gap("The hiring workflow shipped without a held-out test set.", ["r2"]);
    const r = vetSummary([positiveOnR2, counter], withCounter(["r2"]));
    expect(r.kept).toEqual([positiveOnR2]);
    expect(r.complete).toBe(false);
    expect(r.uncoveredCounterEvidence).toEqual(["r2"]);
  });
  it("lists only the uncovered receipts, once each", () => {
    const counter = gap("A later update shows escalations rising again.", ["r2"]);
    const r = vetSummary([counter], withCounter(["r1", "r2", "r1"]));
    expect(r.uncoveredCounterEvidence).toEqual(["r1"]);
    expect(r.complete).toBe(false);
  });
  it("rejects a required receipt that is not approved", () => {
    expect(() => vetSummary([positive], withCounter(["r9"]))).toThrow(/counter-evidence receipt r9 is not approved/);
  });
});

describe("hidden term handling", () => {
  it("rejects empty or non-string hidden terms instead of matching everything", () => {
    for (const bad of ["", "   ", "\u200b"]) {
      expect(() => vetSummary([line("x")], { ...ctx, hiddenTerms: [bad] }), JSON.stringify(bad)).toThrow(/non-empty/);
    }
    expect(() => vetSummary([line("x")], { ...ctx, hiddenTerms: [42 as unknown as string] })).toThrow(/non-empty/);
  });
  it("treats regular-expression characters in a term literally", () => {
    const c = { approvedReceiptIds: ["r1"], hiddenTerms: ["A.B (Co)"] };
    expect(reason(line("Worked with A.B (Co) daily."), c)).toBe("hidden_term");
    expect(reason(line("Worked with AxB (Co) daily."), c)).toBe("kept");
  });
  it("works with no hidden terms", () => {
    expect(reason(line("A neutral statement."), { approvedReceiptIds: ["r1"], hiddenTerms: [] })).toBe("kept");
  });
});

describe("invisible characters of every kind cannot split a hidden term", () => {
  // An independent list of Unicode default-ignorable code points (all of them render as nothing).
  const codePoints: number[] = [
    0x00ad, 0x034f, 0x061c, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x180b, 0x180c, 0x180d, 0x180e, 0x180f,
    ...Array.from({ length: 5 }, (_, i) => 0x200b + i), 0x200f, ...Array.from({ length: 5 }, (_, i) => 0x202a + i),
    ...Array.from({ length: 5 }, (_, i) => 0x2060 + i), ...Array.from({ length: 10 }, (_, i) => 0x2066 + i), 0x3164,
    ...Array.from({ length: 16 }, (_, i) => 0xfe00 + i), 0xfeff, 0xffa0, 0xfff0, 0xfff8, 0x1bca0, 0x1bca3, 0x1d173, 0x1d17a,
    0xe0001, 0xe0020, 0xe0041, 0xe007f, 0xe0100, 0xe01ef,
  ];
  it("each one, inside a term and at its edges", () => {
    for (const cp of codePoints) {
      const c = String.fromCodePoint(cp);
      expect(reason(line(`Nor${c}thfield built it.`)), cp.toString(16)).toBe("hidden_term");
      expect(reason(line(`${c}Northfield built it.`)), cp.toString(16)).toBe("hidden_term");
      expect(reason(line(`Sam${c} Rivera reviewed it.`)), cp.toString(16)).toBe("hidden_term");
    }
  });
  it("several invisible characters in one term are all removed", () => {
    const z = String.fromCodePoint(0x200b), j = String.fromCodePoint(0x2060), w = String.fromCodePoint(0x2063);
    expect(reason(line(`N${z}o${j}r${w}t${z}h${j}f${w}i${z}e${j}l${w}d built it.`))).toBe("hidden_term");
    expect(reason(line(`${z}${z}${z}Northfield${j}${j}${j} built it.`))).toBe("hidden_term");
    const ctx3 = { ...ctx, hiddenTerms: [`N${z}o${j}r${w}thfield`] };
    expect(reason(line("Northfield built it."), ctx3)).toBe("hidden_term");
  });
  it("a hidden term supplied with invisible characters still matches plain text", () => {
    const ctx2 = { ...ctx, hiddenTerms: ["Nor" + String.fromCodePoint(0x2063) + "thfield", "Sam" + String.fromCodePoint(0x034f) + " Rivera"] };
    expect(reason(line("Northfield built it."), ctx2)).toBe("hidden_term");
    expect(reason(line("Sam Rivera built it."), ctx2)).toBe("hidden_term");
  });
});

describe("explicit statements about a person's characteristics and standing", () => {
  it("every additional characteristic word, on its own", () => {
    const words = [
      "gay", "lesbian", "bisexual", "homosexual", "heterosexual", "queer", "nonbinary", "non-binary",
      "christian", "muslim", "jewish", "hindu", "buddhist", "sikh", "atheist", "catholic", "islamic",
      "handicapped", "deaf", "blind", "wheelchair", "autistic", "autism", "adhd", "dyslexia", "dyslexic",
      "divorced", "widowed",
    ];
    for (const w of words) expect(reason(line(`Mentions ${w} in the video.`)), w).toBe("protected_trait_language");
  });
  it("plain statements about the person", () => {
    for (const t of [
      "This person is gay.", "This person is blind.", "This person is older.", "This person is a man.", "She was a girl.",
      "The candidate is very old.", "The applicant is quite a bit older.", "He is middle-aged.", "They were the oldest.",
      "Those are men.", "It is a boy.",
    ]) {
      expect(reason(line(t)), t).toBe("protected_trait_language");
    }
  });
  it("ordinary evidence wording about work or recency stays", () => {
    for (const t of [
      "The newest evidence is about 2 years 8 months old.", "The evidence is older than 24 months.", "The repo is old and unmaintained.",
      "Builds a man-in-the-middle proxy for testing.", "The mansion-sized dataset has 40 million rows.",
      "Fitted a regression model to the ticket data.", "Fitting the classifier took three hours.",
    ]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});

describe("judgement of fit or standing, with no other banned word present", () => {
  it("standalone fit and its forms", () => {
    for (const t of ["This person is a fit for the role.", "It fits the role.", "A fit.", "Not a fit."]) {
      expect(reason(line(t)), t).toBe("recommendation_language");
    }
  });
  it("every shortlist form and suitability wording", () => {
    for (const w of ["shortlist", "shortlists", "shortlisted", "shortlisting", "short-list", "short-listed", "suitable", "unsuitable", "suitability"]) {
      expect(reason(line(`Mentions ${w} here.`)), w).toBe("recommendation_language");
    }
    expect(reason(line("Shortlisting this person is advised."))).toBe("recommendation_language");
  });
});

describe("accents and invisible characters between a letter and its mark", () => {
  const mark = String.fromCodePoint(0x0301); // combining acute
  const cgj = String.fromCodePoint(0x034f); // combining grapheme joiner (default-ignorable)
  const jose = { ...ctx, hiddenTerms: ["Jos" + String.fromCodePoint(0xe9) + " Rivera"] };
  it("matches a hidden accented name however the text spells the accent", () => {
    for (const text of [
      `Jos${String.fromCodePoint(0xe9)} Rivera built the router.`, // precomposed
      `Jose${mark} Rivera built the router.`, // decomposed
      `Jose${cgj}${mark} Rivera built the router.`, // invisible character between base and mark
      `Jose${cgj} Rivera built the router.`,
      "Jose Rivera built the router.", // accent dropped
      `JOSE${mark} RIVERA built the router.`,
    ]) {
      expect(reason(line(text), jose), JSON.stringify(text)).toBe("hidden_term");
    }
  });
  it("matches a plain hidden name against accented or interrupted text, and an interrupted term against plain text", () => {
    const plain = { ...ctx, hiddenTerms: ["Jose Rivera"] };
    expect(reason(line(`Jos${String.fromCodePoint(0xe9)} Rivera built it.`), plain)).toBe("hidden_term");
    expect(reason(line(`Jose${cgj}${mark} Rivera built it.`), plain)).toBe("hidden_term");
    const odd = { ...ctx, hiddenTerms: [`Jose${cgj}${mark} Rivera`] };
    expect(reason(line("Jose Rivera built it."), odd)).toBe("hidden_term");
    expect(reason(line(`Jos${String.fromCodePoint(0xe9)} Rivera built it.`), odd)).toBe("hidden_term");
  });
  it("still respects word boundaries after accents are dropped", () => {
    expect(reason(line(`Joseph${mark} Rivera built it.`), { ...ctx, hiddenTerms: ["Jose Rivera"] })).toBe("kept");
  });
});

describe("ranking people is rejected; ranking things is not", () => {
  it("person-directed ranking constructions", () => {
    for (const t of [
      "This candidate ranks first among all applicants.", "This person is ranked #1.", "She is the top-ranked applicant.",
      "Ranking the candidates puts this one ahead.", "The highest scored individual is this one.", "They are first among the applicants.",
      "The best rated person overall.", "Last of the candidates.", "People are ranked by this score.",
    ]) {
      expect(reason(line(t)), t).toBe("recommendation_language");
    }
  });
  it("technical and ordinary uses of rank stay", () => {
    for (const t of [
      "Builds a ranking model for search results.", "Ranks documents by recency before answering.", "Reports the page rank of the help articles.",
      "Orders tickets by priority.",
    ]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});

describe("plain disclosures about race, ethnicity and birth", () => {
  it("statements about the person", () => {
    for (const t of [
      "The candidate is Black.", "The candidate is Hispanic.", "This person is a white man.", "She is Asian.", "He was Latino.",
      "The applicant is a Native American.", "They are Arab.", "The candidate was born in 1974.", "Born on March 3, 1981.",
      "Mentions a birthday.", "Lists a date of birth.", "Gives a birthplace.", "Shares their DOB.",
    ]) {
      expect(reason(line(t)), t).toBe("protected_trait_language");
    }
  });
  it("legitimate wording about work, colour and dates stays", () => {
    for (const t of [
      "The background colour is white.", "Wrote white papers on routing.", "Uses black-box tests for the router.",
      "The repo was created in 1974-style naming.", "Evidence dated 2024-03-05.", "The project was born at a hackathon.",
      "Reports a 31% drop in 2026.",
    ]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});

describe("genetic, medical, criminal and pay-history disclosures", () => {
  it("statements about the person", () => {
    for (const t of [
      "The candidate has a genetic predisposition to cancer.", "The candidate has a family medical history of cancer.",
      "A family history of heart disease.", "Shares genetic test results.", "Has a hereditary condition.", "They are predisposed to illness.",
      "The candidate was diagnosed last year.", "This person takes medication.", "The applicant had surgery in March.",
      "She has diabetes.", "He has HIV.", "The candidate discusses their mental health.", "The applicant is on medical leave.",
      "The candidate has a criminal record.", "He was convicted in 2015.", "She was arrested once.", "A felony conviction.",
      "Lists their salary history.", "Shares a pay history.",
    ]) {
      expect(reason(line(t)), t).toBe("protected_trait_language");
    }
  });
  it("technical and ordinary wording stays", () => {
    for (const t of [
      "Built a genetic algorithm to tune the router.", "Uses DNA-style sequence alignment for log matching.",
      "Writes a diagnosis report for failed deployments.", "The tool prescribes a fix for each error.",
      "Tracks the history of each support ticket.", "Cleans up the family of tests in the repo.",
    ]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});
