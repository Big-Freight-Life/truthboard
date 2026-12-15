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
const CTX = { job: "Support Automation Engineer", company: "Northfield Freight", link: "https://truthboard.example/invite/abc" };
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

describe("what a saved template may say: bypasses closed in review (E1 must-fix 1)", () => {
  const problem = (intro: string, subject = "S") => templateProblem(normalizeTemplate({ subject, intro }));

  it("refuses links in any form: a bare domain or path, mailto, any scheme, //host, an IP address", () => {
    for (const text of [
      "Apply at evil.com/login today.", "See bit.ly/x", "Go to example.org", "Visit careers.acme.co.uk", "Our site is acme.io",
      "Write to mailto:jobs@acme.example", "ftp://files.acme.example", "Open //evil.com now", "Try git+ssh://host/repo", "Reach 192.168.0.1 directly",
      "Docs at notes.example/path", "HTTPS://EXAMPLE.COM", "Visit www.acmecareers.example", "Open //intranet/jobs",
    ]) expect(problem(text), text).toBe("template_link");
    for (const text of ["Thanks for applying.", "You can share a repository or a write-up.", "Show us work, for example a walkthrough.", "Node and React work is welcome.", "We're at 3.5 stars, version 2.0."]) expect(problem(text), text).toBeNull();
  });

  it("checks the text after NFKC, so full-width letters can't hide a link or wording", () => {
    expect(problem("See ｈｔｔｐｓ：／／example．com")).toBe("template_link");
    expect(problem("Ｙｏｕ ｍｕｓｔ share.")).toBe("template_required_wording");
    expect(normalizeTemplate({ subject: "Ｊｏｂ {job}", intro: "ﬁne" })).toEqual({ subject: "Job {job}", intro: "fine" });
  });

  it("refuses hidden and control characters: a zero-width space inside a link, bidi overrides, other format and control characters", () => {
    expect(problem("See https:​//example.com")).toBe("template_characters");
    expect(problem("Hello​there")).toBe("template_characters");
    expect(problem("Fine.", "Reversed ‮txt.exe")).toBe("template_characters");
    expect(problem("Line break")).toBe("template_characters");
    expect(problem("Para break")).toBe("template_characters");
    expect(problem("Tab\there")).toBe("template_characters");
    expect(problem("Bell\u0007")).toBe("template_characters");
    expect(problem("Fine.", "Soft­hyphen")).toBe("template_characters");
    expect(problem("Two lines\nare fine in the intro.")).toBeNull();
  });

  it("keeps the subject on one line: no line feed, carriage return or line separator", () => {
    expect(problem("Fine.", "Subject\nBcc: someone@example.test")).toBe("subject_line_break");
    expect(problem("Fine.", "Subject\rBcc: x")).toBe("subject_line_break");
    expect(problem("Fine.", "Subject\r\nBcc: x")).toBe("subject_line_break");
    expect(problem("Fine.", "Subject more")).toBe("subject_line_break");
    expect(problem("Fine.", "Subject\u0085more")).toBe("subject_line_break");
    expect(problem("Fine.", "  Subject for {job}  ")).toBeNull();
  });

  it("refuses required wording across extra spaces and line breaks, and must, compulsory, obligatory, need to", () => {
    for (const text of ["You  must share.", "You\nmust share.", "Sharing is\n\nrequired.", "Applicants must share work.", "Sharing is compulsory.", "This step is obligatory.", "You need to share your work.", "Everyone needs to share.", "Each person has to share."]) expect(problem(text), JSON.stringify(text)).toBe("template_required_wording");
    expect(problem("Fine.", "You  must  apply")).toBe("template_required_wording");
    expect(problem("Share what you like. Nothing else is needed.")).toBeNull();
  });
});

describe("what a saved template may say: the structural link rule and look-alikes (E1 re-review)", () => {
  const problem = (intro: string, subject = "S") => templateProblem(normalizeTemplate({ subject, intro }));

  it("treats any letters or digits, a dot and a letter with no space as a link, whatever the ending or script", () => {
    for (const text of ["Apply at evil.click", "See evil.ru", "Visit аррlе.com", "Mail jobs at acme.example", "Our page: {company}.com", "Go to {job}.jobs", "See 1.example", "Write to MAILTO:hr", "Open FTP://intranet", "Visit www.2048", "Visit evil。com", "Visit evil｡com"]) expect(problem(text), text).toBe("template_link");
    // NFKC maps U+FF61 to U+3002; templateProblem refuses both ideographic dots even if a caller skips normalizeTemplate.
    for (const dot of ["\u3002", "\uFF61"]) expect(templateProblem({ subject: "S", intro: `Visit evil${dot}com` }), dot.codePointAt(0)!.toString(16)).toBe("template_link");
    expect(problem("Fine.", "Apply via {company}.com")).toBe("template_link");
  });

  it("refuses 'e.g.', 'i.e.' and 'Node.js' too: an accepted false positive the Admin can rephrase", () => {
    for (const text of ["Show us work, e.g. a walkthrough.", "Short, i.e. a page.", "Node.js work is welcome."]) expect(problem(text), text).toBe("template_link");
    for (const text of ["We're at 3.5 stars.", "Thanks. See you soon.", "Version 2.0 shipped."]) expect(problem(text), text).toBeNull();
  });

  it("refuses combining marks, surrogates and the blank-looking fillers, which can hide a dot or a space", () => {
    expect(problem("Visit apple͏.com")).toBe("template_characters");
    expect(problem("Visit apple️.com")).toBe("template_characters");
    expect(problem("Circled a⃝")).toBe("template_characters");
    expect(problem("Broken \uD800 text")).toBe("template_characters");
    for (const filler of ["ᅟ", "ᅠ", "ㅤ", "ﾠ", "⠀"]) {
      expect(problem(`You${filler}must share.`), filler.codePointAt(0)!.toString(16)).toBe("template_characters");
      expect(problem("Fine.", `Subject${filler}here`), filler.codePointAt(0)!.toString(16)).toBe("template_characters");
    }
    // NFKC maps U+3164 and U+FFA0 to U+1160; templateProblem refuses each even if a caller skips normalizeTemplate.
    for (const filler of ["\u115F", "\u1160", "\u3164", "\uFFA0", "\u2800"]) expect(templateProblem({ subject: "S", intro: `You${filler}must share.` }), filler.codePointAt(0)!.toString(16)).toBe("template_characters");
    // A combining accent that NFKC composes into one letter stays allowed.
    expect(problem("Café meetups are fine.")).toBeNull();
  });

  it("checks wording with {job} and {company} filled by a neutral letter", () => {
    expect(problem("{company} must see your work.")).toBe("template_required_wording");
    expect(problem("Thanks for applying for {job} at {company}.")).toBeNull();
  });
});

describe("composeEmail refuses to send a blank required line", () => {
  it("throws when a kind's {link} or {update} is missing or empty, and fills it otherwise", () => {
    expect(() => composeEmail("invite", { job: "J", company: "C" })).toThrow("missing_locked_value");
    expect(() => composeEmail("referral", { job: "J", company: "C", link: "" })).toThrow("missing_locked_value");
    expect(() => composeEmail("referral", { job: "J", company: "C", link: "   " })).toThrow("missing_locked_value");
    expect(() => composeEmail("update", { job: "J", company: "C", link: "L" })).toThrow("missing_locked_value");
    expect(() => composeEmail("update", { job: "J", company: "C", update: "" })).toThrow("missing_locked_value");
    expect(composeEmail("update", { job: "J", company: "C", update: "U" }).locked).toEqual(["U"]);
    expect(composeEmail("invite", { job: "J", company: "C", link: "L" }).locked[0]).toBe("L");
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
