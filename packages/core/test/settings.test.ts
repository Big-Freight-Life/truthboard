import { describe, expect, it } from "vitest";
import {
  CANDIDATE_UPDATE_WORDING,
  DEFAULT_TIME_ZONE,
  INTRO_MAX,
  SUBJECT_MAX,
  TEMPLATES,
  TEMPLATE_KINDS,
  TIME_ZONES,
  composeEmail,
  defaultsProblem,
  isTimeZone,
  normalizeTemplate,
  templateProblem,
  textLength,
  timeZoneLabel,
} from "../src/index";

// E1 (spec 6h): company settings rules. Ported from prototype/test.mjs ("required template lines can’t be removed…",
// "every settings change is audited…" for the defaults bounds) and settings.js.
const CTX = { job: "Support Automation Engineer", company: "Northfield Freight", link: "https://truthboard.example/invite/abc", update: "" };
const OPTIONAL = "Taking part is optional";
const ANOTHER_WAY = "another way to show your skills";

describe("templates keep their required lines", () => {
  it("the invite keeps the link, 'taking part is optional' and 'another way to show your skills' whatever the intro says", () => {
    const m = composeEmail("invite", CTX, { subject: "Your work for {job}", intro: "Hello from {company}. Show us your work for {job}." });
    expect(m.body.startsWith("Hello from Northfield Freight. Show us your work for Support Automation Engineer.")).toBe(true);
    expect(m.subject).toBe("Your work for Support Automation Engineer");
    expect(m.body).toContain("Taking part is optional. Your application continues either way.");
    expect(m.body).toContain(ANOTHER_WAY);
    expect(m.body).toContain(CTX.link);
    expect(m.locked).toEqual([CTX.link, TEMPLATES.invite.locked[1]]);
  });

  it("extra fields on the saved text (an empty 'locked' list) can't remove a required line", () => {
    const saved = { subject: "S", intro: "x", locked: [] } as unknown as { subject: string; intro: string };
    const m = composeEmail("invite", { job: "J", company: "C", link: "L" }, saved);
    expect(m.body).toContain(OPTIONAL);
    expect(m.locked).toHaveLength(TEMPLATES.invite.locked.length);
  });

  it("the referral keeps its link and both required sentences, in order", () => {
    const body = composeEmail("referral", { job: "J", company: "C", link: "L" }).body;
    expect(body).toMatch(/Taking part is optional[\s\S]*another way to show your skills/);
    expect(body).toContain("\n\nL\n\n");
  });

  it("saved text fills only {job} and {company}: a stored {link} or {update} is never filled", () => {
    const m = composeEmail("invite", { job: "J", company: "C", link: "LINK", update: "UPDATE" }, { subject: "{job} {link}", intro: "{company} {update}" });
    expect(m.subject).toBe("J {link}");
    expect(m.intro).toBe("C {update}");
    expect(m.locked[0]).toBe("LINK");
  });

  it("the update carries the update in its fixed wording", () => {
    const update = `${CANDIDATE_UPDATE_WORDING.talk[0]}. ${CANDIDATE_UPDATE_WORDING.talk[1]}`;
    const m = composeEmail("update", { job: "J", company: "C", update }, { subject: "News about {job}", intro: "An update from {company}." });
    expect(m.body).toBe(`An update from C.\n\n${update}`);
    expect(m.body).toContain(CANDIDATE_UPDATE_WORDING.talk[1]);
  });

  it("with nothing saved, each kind uses its default subject and intro", () => {
    for (const kind of TEMPLATE_KINDS) {
      const m = composeEmail(kind, { job: "J", company: "C", link: "L", update: "U" }, null);
      expect(m.intro).toBe(TEMPLATES[kind].intro.split("{job}").join("J").split("{company}").join("C"));
    }
  });

  it("every default template that invites someone locks the link and both required sentences; the update locks the update", () => {
    for (const kind of ["invite", "referral"] as const) {
      const locked = TEMPLATES[kind].locked.join("\n");
      expect(locked).toContain("{link}");
      expect(locked).toContain(OPTIONAL);
      expect(locked).toContain(ANOTHER_WAY);
    }
    expect(TEMPLATES.update.locked).toEqual(["{update}"]);
    for (const kind of TEMPLATE_KINDS) expect(templateProblem({ subject: TEMPLATES[kind].subject, intro: TEMPLATES[kind].intro }), kind).toBeNull();
  });

  it("saved text fills only {job} and {company}, once: a job title holding '{company}' or '{link}' stays as written", () => {
    const m = composeEmail("invite", { job: "{company} {link}", company: "C", link: "L" }, { subject: "{job}", intro: "{job} at {company}" });
    expect(m.subject).toBe("{company} {link}");
    expect(m.intro).toBe("{company} {link} at C");
  });
});

describe("what a saved template may say", () => {
  const problem = (intro: string, subject = "S") => templateProblem(normalizeTemplate({ subject, intro }));

  it("refuses the prototype's bad intros: empty, 'mandatory', 'you must', a link and another placeholder", () => {
    expect(problem("")).toBe("intro_missing");
    expect(problem("Taking part is mandatory.")).toBe("template_required_wording");
    expect(problem("You must share your work.")).toBe("template_required_wording");
    expect(problem("See https://example.com")).toBe("template_link");
    expect(problem("Hi {name}")).toBe("template_placeholder");
  });

  it("checks the subject too", () => {
    expect(problem("Fine.", "")).toBe("subject_missing");
    expect(problem("Fine.", "Visit www.example.com")).toBe("template_link");
    expect(problem("Fine.", "This is required to continue")).toBe("template_required_wording");
    expect(problem("Fine.", "{link} for {job}")).toBe("template_placeholder");
    expect(problem("Fine.", "Your work for {job} at {company}")).toBeNull();
  });

  it("refuses each required-wording phrase", () => {
    for (const s of ["It is mandatory.", "You must apply.", "Sharing is required.", "Samples are required.", "You are required to share.", "You have to share."]) expect(problem(s), s).toBe("template_required_wording");
    expect(problem("Show us something you're proud of.")).toBeNull();
  });

  it("caps the subject at 120 and the intro at 600, counting an emoji once", () => {
    expect(SUBJECT_MAX).toBe(120);
    expect(INTRO_MAX).toBe(600);
    expect(problem("Fine.", "😀".repeat(120))).toBeNull();
    expect(problem("Fine.", "😀".repeat(121))).toBe("subject_too_long");
    expect(problem("a".repeat(600))).toBeNull();
    expect(problem("😀".repeat(600))).toBeNull();
    expect(problem("a".repeat(601))).toBe("intro_too_long");
    expect(textLength("😀a")).toBe(2);
  });

  it("normalizes before checking: the subject trimmed, the intro trimmed with carriage returns removed; a non-string is empty", () => {
    expect(normalizeTemplate({ subject: "  Hi {job}  ", intro: " \r\nLine one\r\nLine two\r\n " })).toEqual({ subject: "Hi {job}", intro: "Line one\nLine two" });
    expect(normalizeTemplate({ subject: 7, intro: null })).toEqual({ subject: "", intro: "" });
  });
});

describe("company defaults", () => {
  it("allows 1 to 4 samples and a U.S. time zone, default Central", () => {
    for (const n of [1, 2, 3, 4]) expect(defaultsProblem({ minSamples: n, timeZone: "America/Denver" })).toBeNull();
    for (const n of [0, 5, 2.5, "3", Number.NaN]) expect(defaultsProblem({ minSamples: n, timeZone: "America/Denver" }), String(n)).toBe("min_samples_invalid");
    expect(defaultsProblem({ minSamples: 2, timeZone: "Europe/London" })).toBe("time_zone_invalid");
    expect(defaultsProblem({ minSamples: 2, timeZone: 3 })).toBe("time_zone_invalid");
    expect(DEFAULT_TIME_ZONE).toBe("America/Chicago");
    expect(TIME_ZONES.map(([tz]) => tz)).toContain(DEFAULT_TIME_ZONE);
  });

  it("knows each time zone's label", () => {
    expect(isTimeZone("Pacific/Honolulu")).toBe(true);
    expect(isTimeZone("UTC")).toBe(false);
    expect(isTimeZone("toString")).toBe(false);
    expect(timeZoneLabel("America/Chicago")).toBe("Central");
    expect(timeZoneLabel("America/Denver")).toBe("Mountain");
    expect(timeZoneLabel("Mars/Base")).toBe("Mars/Base");
  });
});
