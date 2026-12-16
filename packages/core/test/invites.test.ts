import { describe, expect, it } from "vitest";
import {
  LINK_KIND_LABEL, MAX_INVITE_EMAILS, MAX_LINK_LABEL, MAX_REFERRER_NAME, SMALL_COUNT_MIN, SOURCE_KINDS,
  applicantEmails, freeTextProblem, hiddenShared, inviteLive, referrerName, referrerView, shareProblem, sourceLabel,
} from "../src/index";

describe("I1 invite links", () => {
  it("open only for a published job at an approved company", () => {
    expect(inviteLive({ status: "published" }, { status: "approved" })).toBe(true);
    for (const status of ["draft", "closed"]) expect(inviteLive({ status }, { status: "approved" }), status).toBe(false);
    for (const status of ["unreviewed", "needs-info", "rejected", "suspended"]) expect(inviteLive({ status: "published" }, { status }), status).toBe(false);
    expect(inviteLive(null, { status: "approved" })).toBe(false);
    expect(inviteLive({ status: "published" }, null)).toBe(false);
  });

  it("names the plain link and each source kind as the prototype does", () => {
    expect(SOURCE_KINDS).toEqual(["board", "careers", "event"]);
    expect(LINK_KIND_LABEL).toEqual({ ats: "ATS auto-reply", board: "Job board posting", careers: "Careers page", event: "Event", referral: "Team referrals" });
  });
});

describe("I1 small-count suppression (minimum 3)", () => {
  it("hides a shared count where 1 or 2 people started, never where nobody or 3+ started", () => {
    expect(SMALL_COUNT_MIN).toBe(3);
    expect(hiddenShared([{ started: 0 }, { started: 3 }, { started: 9 }])).toEqual([false, false, false]);
    expect(hiddenShared([{ started: 1 }, { started: 2 }, { started: 5 }])).toEqual([true, true, false]);
  });

  it("a lone hidden shared count also hides the next smallest, so it can't be worked out from the total", () => {
    // prototype test: srcGuard([{started:5,shared:2},{started:1,shared:1},{started:4,shared:1}])
    expect(hiddenShared([{ started: 5 }, { started: 1 }, { started: 4 }])).toEqual([false, true, true]);
    // The smallest shown row with any starts, not a row nobody started.
    expect(hiddenShared([{ started: 0 }, { started: 2 }, { started: 7 }, { started: 3 }])).toEqual([false, true, false, true]);
    // A lone hidden row with no other started row stays the only one hidden.
    expect(hiddenShared([{ started: 2 }, { started: 0 }])).toEqual([true, false]);
    // Ties: the first of the smallest.
    expect(hiddenShared([{ started: 1 }, { started: 4 }, { started: 4 }])).toEqual([true, true, false]);
  });
});

describe("I1 referrer view", () => {
  it("shows nothing until 3 opened, and the shared count only from 3 started", () => {
    expect(referrerView({ opened: 2, started: 2, shared: 1 })).toEqual({ ready: false });
    expect(referrerView({ opened: 3, started: 2, shared: 1 })).toEqual({ ready: true, opened: 3, started: 2, shared: null });
    expect(referrerView({ opened: 5, started: 3, shared: 1 })).toEqual({ ready: true, opened: 5, started: 3, shared: 1 });
  });
});

describe("I1 free text shown outside the company", () => {
  it("source link names are optional, at most 60 characters, plain text", () => {
    expect(sourceLabel("  Austin AI meetup ")).toEqual({ label: "Austin AI meetup" });
    expect(sourceLabel("")).toEqual({ label: "" });
    expect(sourceLabel(undefined)).toEqual({ label: "" });
    expect(sourceLabel("x".repeat(MAX_LINK_LABEL))).toEqual({ label: "x".repeat(60) });
    expect(sourceLabel("x".repeat(MAX_LINK_LABEL + 1))).toEqual({ problem: "label_too_long" });
    expect(sourceLabel("Board​post")).toEqual({ problem: "label_characters" });
    expect(sourceLabel("See evil.click")).toEqual({ problem: "label_link" });
    expect(sourceLabel("Ｆａｉｒ")).toEqual({ label: "Fair" });
  });

  it("a referrer's chosen name is required, at most 60 characters, plain text", () => {
    expect(referrerName(" Priya Shah ")).toEqual({ name: "Priya Shah" });
    expect(referrerName("Dr. Lee")).toEqual({ name: "Dr. Lee" });
    for (const raw of ["", "   ", null, 7]) expect(referrerName(raw)).toEqual({ problem: "name_missing" });
    expect(referrerName("x".repeat(MAX_REFERRER_NAME))).toEqual({ name: "x".repeat(60) });
    expect(referrerName("x".repeat(MAX_REFERRER_NAME + 1))).toEqual({ problem: "name_too_long" });
    expect(referrerName("Priya‮Shah")).toEqual({ problem: "name_characters" });
    expect(referrerName("priya@evil.com")).toEqual({ problem: "name_link" });
  });

  it("uses the same hidden-character and link rules as saved templates", () => {
    expect(freeTextProblem("Plain words")).toBeNull();
    expect(freeTextProblem("á")).toBe("text_characters");
    expect(freeTextProblem("www.example")).toBe("text_link");
    expect(freeTextProblem("https://x")).toBe("text_link");
  });
});

describe("I1 applicant emails", () => {
  it("splits, lowercases and de-duplicates pasted addresses", () => {
    expect(applicantEmails("A@x.com, b@y.org;\na@X.com  c@z.io")).toEqual({ emails: ["a@x.com", "b@y.org", "c@z.io"] });
  });
  it("refuses an empty list, bad entries (by position and count, never their text) and too many", () => {
    expect(applicantEmails("  ")).toEqual({ problem: "emails_missing", positions: [], badCount: 0 });
    expect(applicantEmails(undefined)).toEqual({ problem: "emails_missing", positions: [], badCount: 0 });
    // Positions count entries as pasted (1-based, before duplicates are dropped); at most three are listed.
    expect(applicantEmails("a@x.com nope b@ a@x.com c@d e f")).toEqual({ problem: "emails_invalid", positions: [2, 3, 5], badCount: 5 });
    expect(applicantEmails("nope")).toEqual({ problem: "emails_invalid", positions: [1], badCount: 1 });
    const many = Array.from({ length: MAX_INVITE_EMAILS + 1 }, (_, i) => `p${i}@x.com`).join(" ");
    expect(applicantEmails(many)).toEqual({ problem: "emails_too_many", positions: [], badCount: 0 });
    expect(applicantEmails(Array.from({ length: MAX_INVITE_EMAILS }, (_, i) => `p${i}@x.com`).join(" "))).toHaveProperty("emails");
  });
  it("accepts one @ with a dot somewhere inside the domain, as the old pattern did", () => {
    for (const ok of ["a@b.co", "x@y.com", "first.last@sub.example.org", "x@a.b.", "x@.a.b", "a+b@c.d"]) expect(applicantEmails(ok), ok).toEqual({ emails: [ok] });
    for (const bad of ["a@b", "@b.co", "a@", "a@.b", "a@b.", "a@@b.co", "a@b@c.d", "a.b.c", "a@."]) expect(applicantEmails(bad), bad).toMatchObject({ problem: "emails_invalid" });
  });
  it("checks a long crafted entry quickly (no backtracking pattern)", () => {
    const crafted = `!@!.${"!.".repeat(50_000)}`.slice(0, -1) + "@";
    const started = performance.now();
    expect(applicantEmails(crafted)).toMatchObject({ problem: "emails_invalid", badCount: 1 });
    expect(performance.now() - started).toBeLessThan(200);
  });
  it("never returns any of the pasted text in a refusal", () => {
    const refusal = applicantEmails("secret-person@ other.person@nowhere x@y.com");
    expect(refusal).toMatchObject({ problem: "emails_invalid", badCount: 2 });
    expect(JSON.stringify(refusal)).not.toMatch(/secret|person|nowhere|@/);
  });
});

describe("I1 sharing with an invited job", () => {
  it("needs confirmed sharing choices and at least one approved sample", () => {
    expect(shareProblem({ approvedSamples: 1, readyForEmployers: true })).toBeNull();
    expect(shareProblem({ approvedSamples: 0, readyForEmployers: true })).toBe("no_approved_sample");
    expect(shareProblem({ approvedSamples: 3, readyForEmployers: false })).toBe("sharing_choices_needed");
    expect(shareProblem({ approvedSamples: 0, readyForEmployers: false })).toBe("sharing_choices_needed");
  });
});
